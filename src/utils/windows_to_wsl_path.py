import os
import re


def windows_to_wsl_path(win_path):
    # Ensure the input path is absolute
    win_path = os.path.abspath(win_path)

    # Split the drive letter and the rest of the path
    drive, path = os.path.splitdrive(win_path)

    # Remove the colon from the drive and replace backslashes with forward slashes
    wsl_path = "/mnt/" + drive[:-1].lower() + path.replace("\\", "/")

    return wsl_path


def wsl_to_windows_path(path):
    """Convert a WSL path (/mnt/c/...) to a Windows path (C:\\...).
    Returns the path unchanged if it's not a WSL-style path."""
    match = re.match(r"^/mnt/([a-z])(/.*)?$", path)
    if match:
        drive = match.group(1).upper()
        rest = (match.group(2) or "").replace("/", "\\")
        return f"{drive}:{rest}"
    return path
