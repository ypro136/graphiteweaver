# Harness Installation Guide

## Quick Install (Recommended)

```bash
# Install for current user (recommended)
./install.sh --user

# Or install system-wide (requires sudo)
sudo ./install.sh --system
```

## What Gets Installed

| Component | Location (--user) | Location (--system) |
|-----------|-------------------|---------------------|
| CLI binary (`harness`) | `~/.local/bin/harness` | `/usr/local/bin/harness` |
| GUI launcher (`harness-gui`) | `~/.local/bin/harness-gui` | `/usr/local/bin/harness-gui` |
| Desktop entry | `~/.local/share/applications/harness.desktop` | `/usr/local/share/applications/harness.desktop` |
| Icon | `~/.local/share/icons/hicolor/256x256/apps/harness.svg` | `/usr/local/share/icons/hicolor/256x256/apps/harness.svg` |

## After Installation

### Terminal Usage
```bash
# Restart your shell or run:
source ~/.bashrc  # or ~/.zshrc

# Now you can run:
harness --help
harness run "your task"
harness run:report --graph my-graph "task"
```

### GUI Launch
- **From terminal:** `harness-gui`
- **From app menu:** Search for "Harness" in your application launcher
- **From terminal:** Opens the web UI at `http://127.0.0.1:5173`

### Custom Installation Prefix
```bash
./install.sh --prefix /opt/harness
```

## Development Installation

If you're developing on Harness itself:

```bash
# Clone the repo
git clone https://github.com/your-org/harness.git
cd harness

# Install dependencies
pnpm install

# Build everything
pnpm build

# Install locally for development
./install.sh --user
```

## Uninstalling

```bash
# Remove binaries
rm -f ~/.local/bin/harness ~/.local/bin/harness-gui

# Remove desktop entry
rm -f ~/.local/share/applications/harness.desktop

# Remove icon
rm -f ~/.local/share/icons/hicolor/256x256/apps/harness.svg

# Update desktop database
update-desktop-database ~/.local/share/applications
```

## PATH Configuration

The installer automatically adds `~/.local/bin` to your PATH in `~/.bashrc` or `~/.zshrc`.

After installation, run:
```bash
source ~/.bashrc  # or ~/.zshrc
```

Or restart your terminal.

## Troubleshooting

### Command not found after install
```bash
# Reload shell config
source ~/.bashrc  # or ~/.zshrc

# Or verify PATH
echo $PATH | grep -q ~/.local/bin && echo "OK" || echo "Missing from PATH"
```

### GUI won't start
```bash
# Check if frontend is built
ls packages/frontend/dist/

# Rebuild if needed
pnpm --filter @harness/frontend build
```

### Desktop entry not showing
```bash
# Update desktop database
update-desktop-database ~/.local/share/applications

# Update icon cache
gtk-update-icon-cache -f -t ~/.local/share/icons/hicolor
```

## Custom Installation Locations

| Option | Description |
|--------|-------------|
| `--user` | Install to `~/.local` (default) |
| `--system` | Install to `/usr/local` (requires sudo) |
| `--prefix PATH` | Custom installation prefix |
| `--branch BRANCH` | Git branch to install (default: main) |

## Environment Variables

| Variable | Description |
|----------|-------------|
| `HARNESS_PROJECT_ROOT` | Override project root for GUI launcher |
| `HARNESS_CONFIG` | Config file path (default: `~/.config/harness/config.yaml`) |

## Updating

```bash
# Re-run the installer
./install.sh --user

# Or pull latest and rebuild
git pull
pnpm install
pnpm build
./install.sh --user
```