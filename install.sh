#!/usr/bin/env bash
# Install script for GraphiteWeaver CLI
# Usage: curl -fsSL https://raw.githubusercontent.com/.../install.sh | bash
# Or: ./install.sh [--user|--system] [--prefix PATH]

set -euo pipefail

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Default values
INSTALL_PREFIX="${HOME}/.local"
INSTALL_MODE="user"
REPO_URL="https://github.com/your-org/graphiteweaver.git"  # Update this
BRANCH="main"

# Parse arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        --user)
            INSTALL_MODE="user"
            INSTALL_PREFIX="${HOME}/.local"
            shift
            ;;
        --system)
            INSTALL_MODE="system"
            INSTALL_PREFIX="/usr/local"
            shift
            ;;
        --prefix)
            INSTALL_PREFIX="$2"
            shift 2
            ;;
        --branch)
            BRANCH="$2"
            shift 2
            ;;
        --help|-h)
            echo "Usage: $0 [options]"
            echo "Options:"
            echo "  --user       Install for current user (default: ~/.local)"
            echo "  --system     Install system-wide (requires sudo, default: /usr/local)"
            echo "  --prefix DIR Custom installation prefix"
            echo "  --branch BR  Git branch to install (default: main)"
            echo "  --help       Show this help"
            exit 0
            ;;
        *)
            echo -e "${RED}Unknown option: $1${NC}"
            exit 1
            ;;
    esac
done

BIN_DIR="${INSTALL_PREFIX}/bin"
DESKTOP_DIR="${INSTALL_PREFIX}/share/applications"
ICON_DIR="${INSTALL_PREFIX}/share/icons/hicolor/256x256/apps"

echo -e "${BLUE}Installing GraphiteWeaver...${NC}"
echo "  Prefix: ${INSTALL_PREFIX}"
echo "  Bin dir: ${BIN_DIR}"
echo "  Desktop dir: ${DESKTOP_DIR}"

# Check if we need sudo for system install
if [[ "${INSTALL_MODE}" == "system" ]] && [[ $EUID -ne 0 ]]; then
    echo -e "${RED}System install requires sudo. Re-run with sudo or use --user.${NC}"
    exit 1
fi

# Create directories
mkdir -p "${BIN_DIR}" "${DESKTOP_DIR}" "${ICON_DIR}"

# Get the directory of this script
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="${SCRIPT_DIR}"

# Build the CLI if needed
echo -e "${BLUE}Building CLI...${NC}"
cd "${PROJECT_ROOT}"
if [[ ! -f "packages/cli/dist/index.js" ]]; then
    echo "Building project..."
    pnpm --filter @graphiteweaver/cli build
fi

# Install CLI binary
echo -e "${BLUE}Installing CLI to ${BIN_DIR}/graphiteweaver...${NC}"
cat > "${BIN_DIR}/graphiteweaver" << EOF
#!/usr/bin/env node
// GraphiteWeaver CLI entry point - uses hardcoded project root from installation
const path = require('path');
const projectRoot = '${PROJECT_ROOT}';
require(path.join(projectRoot, 'packages/cli/dist/index.js'));
EOF
chmod +x "${BIN_DIR}/graphiteweaver"

# Install GUI launcher
echo -e "${BLUE}Installing GUI launcher to ${BIN_DIR}/graphiteweaver-gui...${NC}"
cat > "${BIN_DIR}/graphiteweaver-gui" << EOF
#!/usr/bin/env bash
# GraphiteWeaver GUI launcher
# Opens the GraphiteWeaver web UI in the default browser

# Project root (hardcoded from installation)
PROJECT_ROOT="${PROJECT_ROOT}"

cd "\${PROJECT_ROOT}"

# Check if the frontend is built
if [[ ! -d "packages/frontend/dist" ]]; then
    echo "Building frontend..."
    pnpm --filter @graphiteweaver/frontend build
fi

# Start the dev server in background and open browser
echo "Starting GraphiteWeaver..."
cd packages/frontend
pnpm dev --host 127.0.0.1 --port 5173 &
DEV_SERVER_PID=\$!

# Wait a moment for server to start
sleep 2

# Open browser
if command -v xdg-open &> /dev/null; then
    xdg-open "http://127.0.0.1:5173"
elif command -v open &> /dev/null; then
    open "http://127.0.0.1:5173"
else
    echo "Please open http://127.0.0.1:5173 in your browser"
fi

echo "GraphiteWeaver is running at http://127.0.0.1:5173"
echo "Press Ctrl+C to stop"

# Wait for the dev server
wait \$DEV_SERVER_PID
EOF
chmod +x "${BIN_DIR}/graphiteweaver-gui"

# Install desktop entry
echo -e "${BLUE}Installing desktop entry...${NC}"
cat > "${DESKTOP_DIR}/graphiteweaver.desktop" << EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=GraphiteWeaver
GenericName=Graph-first LLM Harness
Comment=Graph-first LLM harness for software development
Exec=graphiteweaver-gui
Icon=graphiteweaver
Terminal=false
Type=Application
Categories=Development;IDE;
Keywords=graphiteweaver;llm;graph;ai;development;
StartupNotify=true
StartupWMClass=graphiteweaver
EOF

# Create a simple icon (SVG)
cat > "${ICON_DIR}/graphiteweaver.svg" << 'EOF'
<svg width="256" height="256" viewBox="0 0 256 256" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect width="256" height="256" rx="32" fill="#1e293b"/>
  <path d="M128 48 L128 208" stroke="#38bdf8" stroke-width="16" stroke-linecap="round"/>
  <path d="M48 128 L208 128" stroke="#38bdf8" stroke-width="16" stroke-linecap="round"/>
  <circle cx="128" cy="128" r="40" stroke="#38bdf8" stroke-width="8" fill="none"/>
  <path d="M108 128 L128 148 L148 108" stroke="#38bdf8" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
EOF

# Update desktop database
if command -v update-desktop-database &> /dev/null; then
    update-desktop-database "${DESKTOP_DIR}" 2>/dev/null || true
fi

# Update icon cache
if command -v gtk-update-icon-cache &> /dev/null; then
    gtk-update-icon-cache -f -t "$(dirname "${ICON_DIR}")" 2>/dev/null || true
fi

# Add to PATH if not already there
SHELL_RC=""
if [[ -n "${ZSH_VERSION:-}" ]]; then
    SHELL_RC="${HOME}/.zshrc"
elif [[ -n "${BASH_VERSION:-}" ]]; then
    SHELL_RC="${HOME}/.bashrc"
fi

if [[ -n "${SHELL_RC}" ]] && [[ -f "${SHELL_RC}" ]]; then
    if ! grep -q "${BIN_DIR}" "${SHELL_RC}" 2>/dev/null; then
        echo -e "\n# GraphiteWeaver CLI" >> "${SHELL_RC}"
        echo "export PATH=\"${BIN_DIR}:\${PATH}\"" >> "${SHELL_RC}"
        echo -e "${YELLOW}Added ${BIN_DIR} to PATH in ${SHELL_RC}${NC}"
        echo -e "${YELLOW}Run 'source ${SHELL_RC}' or restart your shell${NC}"
    fi
fi

echo -e "${GREEN}Installation complete!${NC}"
echo ""
echo "You can now run:"
echo -e "  ${GREEN}graphiteweaver${NC}        - Run CLI commands"
echo -e "  ${GREEN}graphiteweaver-gui${NC}    - Open the GUI"
echo ""
echo "Or find 'GraphiteWeaver' in your application menu."
echo ""
if [[ "${INSTALL_MODE}" == "user" ]]; then
    echo -e "${YELLOW}Note: You may need to restart your shell or run 'source ~/.bashrc' (or ~/.zshrc)${NC}"
fi