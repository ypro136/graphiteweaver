"""Progressive disclosure tests for skill discovery/loading (FR-014, FR-015, SC-014)."""

from pathlib import Path

import pytest

from harness.skills import clear_skill_cache, discover_skills, load_skill

SKILL_BODY = """---
name: test-skill
description: A test skill
version: 2.0.0
author: Test Author
tags:
  - alpha
  - beta
auto_invoke: true
---
# Body

Full instructions here.
"""


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    clear_skill_cache()
    yield
    clear_skill_cache()


def write_skill(project_root: Path) -> Path:
    skills_dir = project_root / ".harness" / "skills" / "test-skill"
    skills_dir.mkdir(parents=True)
    skill_file = skills_dir / "SKILL.md"
    skill_file.write_text(SKILL_BODY, encoding="utf-8")
    return skill_file


@pytest.mark.asyncio
async def test_discovery_returns_frontmatter_only(tmp_path: Path) -> None:
    """Discovery exposes metadata without the markdown body."""
    write_skill(tmp_path)

    skills = await discover_skills(str(tmp_path))

    skill = next(item for item in skills if item["name"] == "test-skill")
    assert skill["source"] == "graphiteweaver"
    assert skill["frontmatter"]["description"] == "A test skill"
    assert skill["frontmatter"]["version"] == "2.0.0"
    assert skill["frontmatter"]["tags"] == ["alpha", "beta"]
    assert skill["frontmatter"]["auto_invoke"] is True
    assert skill["hasContent"] is True
    assert "content" not in skill


@pytest.mark.asyncio
async def test_load_without_full_omits_body(tmp_path: Path) -> None:
    """Loading without load_full keeps the response metadata-only."""
    write_skill(tmp_path)

    loaded = await load_skill("test-skill", str(tmp_path), load_full=False)

    assert loaded is not None
    assert loaded["name"] == "test-skill"
    assert "content" not in loaded


@pytest.mark.asyncio
async def test_load_full_returns_body(tmp_path: Path) -> None:
    """Loading with load_full returns the body with frontmatter stripped."""
    write_skill(tmp_path)

    loaded = await load_skill("test-skill", str(tmp_path), load_full=True)

    assert loaded is not None
    assert "Full instructions here." in loaded["content"]
    assert "---" not in loaded["content"]
    assert "description: A test skill" not in loaded["content"]


@pytest.mark.asyncio
async def test_load_missing_skill_returns_none(tmp_path: Path) -> None:
    """Unknown skill names return None."""
    assert await load_skill("missing", str(tmp_path), load_full=True) is None
