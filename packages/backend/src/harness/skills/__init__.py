"""Skill management for Harness backend - 7-path discovery, frontmatter parsing, progressive disclosure."""

import asyncio
import hashlib
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

from ..utils.logging import get_logger


@dataclass
class SkillFrontmatter:
    """Skill frontmatter metadata."""
    name: str
    description: str = ""
    version: str = "1.0.0"
    author: str = ""
    tags: list[str] = field(default_factory=list)
    auto_invoke: bool = False
    triggers: list[str] = field(default_factory=list)
    dependencies: list[str] = field(default_factory=list)
    config: dict[str, Any] = field(default_factory=dict)


@dataclass
class DiscoveredSkill:
    """A discovered skill with metadata."""
    name: str
    path: str
    source: str  # 'claude' | 'opencode' | 'graphiteweaver' | 'config'
    scope: str   # 'global' | 'project'
    frontmatter: SkillFrontmatter
    has_content: bool
    content: str | None = None
    mtime: float = 0
    cached_at: float = 0.0
    content_hash: str = ""


# Skill discovery paths in priority order (first match wins).
# Per FR-014: 7 standard paths. Project paths MUST come first so a project
# skill overrides a same-named global skill (T651, SC-014).
SKILL_DISCOVERY_PATHS = [
    # Project paths (higher priority - override global)
    ("project", "claude", Path("{project}") / ".claude" / "skills"),
    ("project", "opencode", Path("{project}") / ".opencode" / "skills"),
    ("project", "graphiteweaver", Path("{project}") / ".harness" / "skills"),
    # Global paths (lower priority)
    ("global", "claude", Path.home() / ".claude" / "skills"),
    ("global", "opencode", Path.home() / ".config" / "opencode" / "skills"),
    ("global", "graphiteweaver", Path.home() / ".config" / "harness" / "skills"),
]

# Built-in skills bundled with Harness (7th path: builtin)
BUILTIN_SKILLS = [
    {
        "name": "prompt-engineering",
        "description": "Best practices for prompt engineering with LLMs",
        "version": "1.0.0",
        "author": "Harness Team",
        "tags": ["prompt", "llm"],
        "auto_invoke": False,
        "triggers": [],
        "dependencies": [],
        "config": {},
    },
    {
        "name": "code-review",
        "description": "Guidelines for reviewing generated code",
        "version": "1.0.0",
        "author": "Harness Team",
        "tags": ["code", "review"],
        "auto_invoke": False,
        "triggers": [],
        "dependencies": [],
        "config": {},
    },
    {
        "name": "test-generation",
        "description": "Patterns for generating unit tests",
        "version": "1.0.0",
        "author": "Harness Team",
        "tags": ["test", "generation"],
        "auto_invoke": False,
        "triggers": [],
        "dependencies": [],
        "config": {},
    },
    {
        "name": "debugging",
        "description": "Techniques for debugging agent workflows",
        "version": "1.0.0",
        "author": "Harness Team",
        "tags": ["debug", "workflow"],
        "auto_invoke": False,
        "triggers": [],
        "dependencies": [],
        "config": {},
    },
    {
        "name": "security-audit",
        "description": "Security audit checklist for generated code",
        "version": "1.0.0",
        "author": "Harness Team",
        "tags": ["security", "audit"],
        "auto_invoke": False,
        "triggers": [],
        "dependencies": [],
        "config": {},
    },
]

# Cache for progressive disclosure
_skill_cache: dict[str, DiscoveredSkill] = {}
_cache_lock = asyncio.Lock()


def _get_discovery_paths(project_root: str | None = None) -> list[tuple]:
    """Get the 7 discovery paths with project root resolved."""
    paths = []
    project_path = Path(project_root) if project_root else Path.cwd()
    
    for scope, source, path_template in SKILL_DISCOVERY_PATHS:
        if "{project}" in str(path_template):
            resolved_path = Path(str(path_template).replace("{project}", str(project_path)))
        else:
            resolved_path = path_template
        
        paths.append((scope, source, resolved_path))
    
    return paths


def _parse_frontmatter(content: str) -> tuple[SkillFrontmatter, str]:
    """Parse YAML frontmatter from skill file content.
    
    Returns (frontmatter, remaining_content)
    """
    if not content.startswith("---"):
        return SkillFrontmatter(name="unknown"), content
    
    try:
        # Find the closing ---
        end_idx = content.find("\n---", 3)
        if end_idx == -1:
            return SkillFrontmatter(name="unknown"), content
        
        frontmatter_str = content[3:end_idx].strip()
        remaining = content[end_idx + 4:].strip()
        
        fm_data = yaml.safe_load(frontmatter_str) or {}
        
        frontmatter = SkillFrontmatter(
            name=fm_data.get("name", "unknown"),
            description=fm_data.get("description", ""),
            version=fm_data.get("version", "1.0.0"),
            author=fm_data.get("author", ""),
            tags=fm_data.get("tags", []),
            auto_invoke=fm_data.get("autoInvoke", fm_data.get("auto_invoke", False)),
            triggers=fm_data.get("triggers", []),
            dependencies=fm_data.get("dependencies", []),
            config=fm_data.get("config", {}),
        )
        
        return frontmatter, remaining
    except Exception:
        return SkillFrontmatter(name="unknown"), content


def _compute_hash(content: str) -> str:
    """Compute SHA256 hash of content."""
    return hashlib.sha256(content.encode()).hexdigest()[:16]


async def discover_skills(
    project_root: str | None = None,
    force_refresh: bool = False,
    cache_ttl: int | None = None,
) -> list[dict[str, Any]]:
    """Discover skills from all 7 paths.
    
    Per FR-014: Skills discovered from 7 paths with precedence:
    project paths override global paths; within same scope, order as listed.
    
    Returns list of skill dicts with frontmatter only (progressive disclosure).
    """
    global _skill_cache
    
    async with _cache_lock:
        if force_refresh:
            _skill_cache.clear()
        
        discovered: dict[str, DiscoveredSkill] = {}  # name -> skill (first match wins)
        paths = _get_discovery_paths(project_root)
        
        for scope, source, path in paths:
            if not path.exists() or not path.is_dir():
                continue
            
            # Scan for SKILL.md files in subdirectories (skills are organized as skill-name/SKILL.md)
            for skill_file in path.rglob("SKILL.md"):
                try:
                    content = skill_file.read_text(encoding="utf-8")
                    mtime = skill_file.stat().st_mtime
                    
                    # Use parent directory name as skill identifier for cache key
                    skill_name = skill_file.parent.name
                    
                    # Check cache
                    cache_key = f"{scope}:{source}:{skill_name}"
                    cached = _skill_cache.get(cache_key)
                    
                    ttl_valid = (
                        cache_ttl is None
                        or (time.time() - cached.cached_at) <= max(0, cache_ttl)
                    ) if cached else False
                    if (
                        cached
                        and not force_refresh
                        and cached.mtime == mtime
                        and ttl_valid
                    ):
                        # Use cached
                        skill = cached
                    else:
                        # Parse frontmatter
                        frontmatter, skill_content = _parse_frontmatter(content)
                        skill = DiscoveredSkill(
                            name=frontmatter.name,
                            path=str(skill_file),
                            source=source,
                            scope=scope,
                            frontmatter=frontmatter,
                            has_content=len(skill_content) > 0,
                            mtime=mtime,
                            cached_at=time.time(),
                            content_hash=_compute_hash(content),
                        )
                        _skill_cache[cache_key] = skill
                    
                    # First match wins (project paths override global)
                    if skill.name not in discovered:
                        discovered[skill.name] = skill
                        
                except Exception as e:
                    get_logger("harness.skills").warning(
                        "skill.load_error", path=str(skill_file), error=str(e)
                    )
                    continue
        
        # Add builtin skills (lowest priority - can be overridden by project/global)
        for builtin in BUILTIN_SKILLS:
            if builtin["name"] not in discovered:
                frontmatter = SkillFrontmatter(**builtin)
                skill = DiscoveredSkill(
                    name=builtin["name"],
                    path=f"builtin://{builtin['name']}",
                    source="builtin",
                    scope="builtin",
                    frontmatter=frontmatter,
                    has_content=True,
                    mtime=0,
                    cached_at=time.time(),
                    content_hash="",
                )
                discovered[builtin["name"]] = skill
        
        # Convert to list of dicts (frontmatter only for progressive disclosure)
        return [
            {
                "name": skill.name,
                "path": skill.path,
                "source": skill.source,
                "scope": skill.scope,
                "frontmatter": {
                    "name": skill.frontmatter.name,
                    "description": skill.frontmatter.description,
                    "version": skill.frontmatter.version,
                    "author": skill.frontmatter.author,
                    "tags": skill.frontmatter.tags,
                    "autoInvoke": skill.frontmatter.auto_invoke,
                    "auto_invoke": skill.frontmatter.auto_invoke,
                    "triggers": skill.frontmatter.triggers,
                    "dependencies": skill.frontmatter.dependencies,
                    "config": skill.frontmatter.config,
                },
                "hasContent": skill.has_content,
            }
            for skill in discovered.values()
        ]


async def load_skill(
    skill_name: str, 
    project_root: str | None = None, 
    load_full: bool = False
) -> dict[str, Any] | None:
    """Load a specific skill by name.
    
    Per FR-015: Progressive disclosure - frontmatter loads first, 
    full content on demand, cached by mtime.
    """
    skills = await discover_skills(project_root)
    
    # Find the skill
    skill_info = next((s for s in skills if s["name"] == skill_name), None)
    if not skill_info:
        return None
    
    # Load full content if requested
    if load_full:
        try:
            content = Path(skill_info["path"]).read_text(encoding="utf-8")
            _, skill_content = _parse_frontmatter(content)
            skill_info["content"] = skill_content
        except Exception:
            skill_info["content"] = ""
    
    return skill_info


async def get_skill_content(skill_name: str, project_root: str | None = None) -> str | None:
    """Get just the skill content (without frontmatter)."""
    skill = await load_skill(skill_name, project_root, load_full=True)
    return skill.get("content") if skill else None


async def expand_skills_for_prompt(
    prompt: str,
    project_root: str | None = None,
    load_full: bool = True,
) -> list[dict[str, Any]]:
    """Expand auto-invoke skills and ``@skill`` mentions at graph-build time.

    Constitution X / FR-015: skills with ``autoInvoke: true`` whose triggers
    match the task, plus any skill explicitly mentioned with ``@name``, are
    loaded and injected into the graph context before execution starts.
    """
    import re

    skills = await discover_skills(project_root)
    prompt_text = prompt or ""
    lowered = prompt_text.lower()
    mentions = set(re.findall(r"@([A-Za-z0-9_-]+)", prompt_text))

    selected: list[dict[str, Any]] = []
    for skill in skills:
        frontmatter = skill.get("frontmatter", {}) or {}
        name = skill["name"]
        auto_invoke = bool(
            frontmatter.get("autoInvoke") or frontmatter.get("auto_invoke")
        )
        triggers = [
            str(trigger).lower()
            for trigger in (frontmatter.get("triggers") or [])
        ]
        trigger_match = auto_invoke and (
            not triggers or any(trigger in lowered for trigger in triggers)
        )
        if name in mentions or trigger_match:
            loaded = await load_skill(name, project_root, load_full=load_full)
            if loaded is not None:
                selected.append(loaded)
    return selected


def clear_skill_cache() -> None:
    """Clear the skill cache."""
    global _skill_cache
    _skill_cache.clear()
