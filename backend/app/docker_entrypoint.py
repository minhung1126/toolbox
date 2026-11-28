"""Container entrypoint that aligns data directory ownership before dropping privileges."""

from __future__ import annotations

import logging
import os
import stat
import sys
from collections.abc import Callable, MutableMapping, Sequence
from pathlib import Path

try:
    import pwd
except ImportError:  # pragma: no cover - Windows local environments lack POSIX pwd
    pwd = None  # type: ignore[assignment]

from backend.app.core.data_paths import data_directory

logger = logging.getLogger(__name__)

APP_USER = "app"


def resolve_runtime_identity(
    username: str = APP_USER,
    *,
    getpwnam_fn: Callable[[str], object] | None = None,
) -> tuple[str, int, int, str]:
    """Return ``(username, uid, gid, home_dir)`` for the unprivileged container user."""
    lookup = getpwnam_fn
    if lookup is None:
        if pwd is None:
            raise RuntimeError("POSIX user lookup is unavailable on this platform")
        lookup = pwd.getpwnam
    try:
        record = lookup(username)
    except KeyError as exc:
        raise RuntimeError(f"Runtime user '{username}' does not exist") from exc
    return username, int(record.pw_uid), int(record.pw_gid), str(record.pw_dir)


def _ensure_entry_owned(
    path: Path,
    st: os.stat_result,
    uid: int,
    gid: int,
    *,
    chown_fn: Callable[..., None],
    chmod_fn: Callable[[Path, int], None],
) -> None:
    if st.st_uid != uid or st.st_gid != gid:
        try:
            chown_fn(path, uid, gid, follow_symlinks=False)
        except OSError as exc:
            logger.warning("Could not change ownership of %s to %d:%d: %s", path, uid, gid, exc)

    if stat.S_ISDIR(st.st_mode):
        mode = stat.S_IMODE(st.st_mode)
        if (mode & 0o700) != 0o700:
            try:
                chmod_fn(path, mode | 0o700)
            except OSError as exc:
                logger.warning("Could not ensure owner permissions on directory %s: %s", path, exc)


def _walk_error(exc: OSError) -> None:
    logger.warning("Could not traverse data directory entry %s: %s", exc.filename or "<unknown>", exc)


def ensure_data_dir_ownership(
    data_dir: Path,
    uid: int,
    gid: int,
    *,
    lstat_fn: Callable[[Path], os.stat_result] = os.lstat,
    chown_fn: Callable[..., None] | None = None,
    chmod_fn: Callable[[Path, int], None] = os.chmod,
) -> None:
    """Align ownership of the persistent data directory without following symlinks."""
    resolved_chown = chown_fn if chown_fn is not None else getattr(os, "chown", None)
    if resolved_chown is None:
        raise RuntimeError("POSIX chown is unavailable on this platform")

    try:
        root_st = lstat_fn(data_dir)
    except FileNotFoundError:
        data_dir.mkdir(parents=True, exist_ok=True)
        root_st = lstat_fn(data_dir)

    if stat.S_ISLNK(root_st.st_mode):
        logger.warning("Data directory %s is a symlink; skipping ownership update", data_dir)
        return
    if not stat.S_ISDIR(root_st.st_mode):
        logger.warning("Data path %s is not a directory; skipping ownership update", data_dir)
        return

    _ensure_entry_owned(data_dir, root_st, uid, gid, chown_fn=resolved_chown, chmod_fn=chmod_fn)

    for dirpath, dirnames, filenames in os.walk(data_dir, topdown=True, followlinks=False, onerror=_walk_error):
        safe_dirnames: list[str] = []
        for dirname in dirnames:
            subdir = Path(dirpath) / dirname
            try:
                sub_st = lstat_fn(subdir)
            except OSError as exc:
                logger.warning("Could not inspect directory %s: %s", subdir, exc)
                continue
            if stat.S_ISLNK(sub_st.st_mode):
                logger.warning("Skipping symlink directory inside data directory: %s", subdir)
                continue
            _ensure_entry_owned(subdir, sub_st, uid, gid, chown_fn=resolved_chown, chmod_fn=chmod_fn)
            safe_dirnames.append(dirname)
        dirnames[:] = safe_dirnames

        for filename in filenames:
            file_path = Path(dirpath) / filename
            try:
                file_st = lstat_fn(file_path)
            except OSError as exc:
                logger.warning("Could not inspect file %s: %s", file_path, exc)
                continue
            if stat.S_ISLNK(file_st.st_mode):
                logger.warning("Skipping symlink file inside data directory: %s", file_path)
                continue
            _ensure_entry_owned(file_path, file_st, uid, gid, chown_fn=resolved_chown, chmod_fn=chmod_fn)


def drop_privileges(
    username: str,
    uid: int,
    gid: int,
    home_dir: str,
    *,
    initgroups_fn: Callable[[str, int], None] | None = None,
    getgroups_fn: Callable[[], list[int]] | None = None,
    setgid_fn: Callable[[int], None] | None = None,
    setuid_fn: Callable[[int], None] | None = None,
    getuid_fn: Callable[[], int] | None = None,
    geteuid_fn: Callable[[], int] | None = None,
    getgid_fn: Callable[[], int] | None = None,
    getegid_fn: Callable[[], int] | None = None,
    env: MutableMapping[str, str] | None = None,
) -> None:
    """Drop root privileges permanently to ``uid:gid`` and reset process environment."""
    resolved_initgroups = initgroups_fn if initgroups_fn is not None else getattr(os, "initgroups", None)
    resolved_getgroups = getgroups_fn if getgroups_fn is not None else getattr(os, "getgroups", None)
    resolved_setgid = setgid_fn if setgid_fn is not None else getattr(os, "setgid", None)
    resolved_setuid = setuid_fn if setuid_fn is not None else getattr(os, "setuid", None)
    resolved_getuid = getuid_fn if getuid_fn is not None else getattr(os, "getuid", None)
    resolved_geteuid = geteuid_fn if geteuid_fn is not None else getattr(os, "geteuid", None)
    resolved_getgid = getgid_fn if getgid_fn is not None else getattr(os, "getgid", None)
    resolved_getegid = getegid_fn if getegid_fn is not None else getattr(os, "getegid", None)

    if None in {
        resolved_initgroups,
        resolved_getgroups,
        resolved_setgid,
        resolved_setuid,
        resolved_getuid,
        resolved_geteuid,
        resolved_getgid,
        resolved_getegid,
    }:
        raise RuntimeError("POSIX privilege dropping APIs are unavailable on this platform")

    try:
        resolved_initgroups(username, gid)
    except OSError as exc:
        # Rootless user namespaces can deny setgroups(2); allow only if no privileged groups remain.
        current_groups = set(resolved_getgroups())
        if not current_groups.issubset({gid}):
            raise RuntimeError(f"Failed to clear supplementary groups: {exc}") from exc
        logger.warning("Skipping supplementary group reset (%s); current groups %s already safe", exc, current_groups)

    resolved_setgid(gid)
    resolved_setuid(uid)

    if resolved_getuid() != uid or resolved_geteuid() != uid or resolved_getgid() != gid or resolved_getegid() != gid:
        raise RuntimeError(f"Failed to drop privileges to {username} ({uid}:{gid})")

    target_env = os.environ if env is None else env
    target_env["HOME"] = home_dir
    target_env["USER"] = username
    target_env["LOGNAME"] = username


def verify_data_dir_access(
    data_dir: Path,
    *,
    euid: int,
    egid: int,
    access_fn: Callable[[Path, int], bool] = os.access,
    lstat_fn: Callable[[Path], os.stat_result] = os.lstat,
) -> bool:
    """Log an actionable diagnostic when the runtime UID/GID lacks access to persistent storage."""
    if not data_dir.exists():
        return True
    if not data_dir.is_dir():
        logger.error("Data path %s is not a directory.", data_dir)
        return False
    if not access_fn(data_dir, os.R_OK | os.W_OK | os.X_OK):
        logger.error(
            "Data directory %s is not readable/writable by uid=%d gid=%d; "
            "ensure host directory permissions allow container access (for example: chown -R %d:%d ./data).",
            data_dir,
            euid,
            egid,
            euid,
            egid,
        )
        return False

    secrets_file = data_dir / ".secrets.json"
    try:
        secrets_st = lstat_fn(secrets_file)
    except FileNotFoundError:
        return True
    except OSError as exc:
        logger.error("Could not inspect %s as uid=%d gid=%d: %s", secrets_file, euid, egid, exc)
        return False

    if not stat.S_ISLNK(secrets_st.st_mode) and not access_fn(secrets_file, os.R_OK):
        logger.error(
            "Secrets file %s is not readable by uid=%d gid=%d; "
            "ensure host file ownership allows container access (for example: chown -R %d:%d ./data).",
            secrets_file,
            euid,
            egid,
            euid,
            egid,
        )
        return False
    return True


def run_entrypoint(
    argv: Sequence[str],
    *,
    data_dir: Path | None = None,
    username: str = APP_USER,
    geteuid_fn: Callable[[], int] | None = None,
    getegid_fn: Callable[[], int] | None = None,
    getpwnam_fn: Callable[[str], object] | None = None,
    lstat_fn: Callable[[Path], os.stat_result] = os.lstat,
    chown_fn: Callable[..., None] | None = None,
    chmod_fn: Callable[[Path, int], None] = os.chmod,
    initgroups_fn: Callable[[str, int], None] | None = None,
    getgroups_fn: Callable[[], list[int]] | None = None,
    setgid_fn: Callable[[int], None] | None = None,
    setuid_fn: Callable[[int], None] | None = None,
    getuid_fn: Callable[[], int] | None = None,
    getgid_fn: Callable[[], int] | None = None,
    access_fn: Callable[[Path, int], bool] = os.access,
    execvp_fn: Callable[[str, list[str]], None] = os.execvp,
    env: MutableMapping[str, str] | None = None,
) -> int:
    """Repair data directory permissions when started as root, drop to ``app``, and exec ``argv``."""
    command = list(argv)
    if not command:
        logger.error("No command passed to container entrypoint.")
        return 2

    resolved_geteuid = geteuid_fn if geteuid_fn is not None else getattr(os, "geteuid", None)
    resolved_getegid = getegid_fn if getegid_fn is not None else getattr(os, "getegid", None)
    if resolved_geteuid is None or resolved_getegid is None:
        raise RuntimeError("POSIX effective UID/GID APIs are unavailable on this platform")

    target_data_dir = data_dir if data_dir is not None else data_directory()
    current_euid = resolved_geteuid()
    current_egid = resolved_getegid()

    if current_euid == 0:
        resolved_user, target_uid, target_gid, home_dir = resolve_runtime_identity(
            username,
            getpwnam_fn=getpwnam_fn,
        )
        ensure_data_dir_ownership(
            target_data_dir,
            target_uid,
            target_gid,
            lstat_fn=lstat_fn,
            chown_fn=chown_fn,
            chmod_fn=chmod_fn,
        )
        drop_privileges(
            resolved_user,
            target_uid,
            target_gid,
            home_dir,
            initgroups_fn=initgroups_fn,
            getgroups_fn=getgroups_fn,
            setgid_fn=setgid_fn,
            setuid_fn=setuid_fn,
            getuid_fn=getuid_fn,
            geteuid_fn=resolved_geteuid,
            getgid_fn=getgid_fn,
            getegid_fn=resolved_getegid,
            env=env,
        )
        current_euid = resolved_geteuid()
        current_egid = resolved_getegid()

    verify_data_dir_access(
        target_data_dir,
        euid=current_euid,
        egid=current_egid,
        access_fn=access_fn,
        lstat_fn=lstat_fn,
    )
    execvp_fn(command[0], command)
    return 0


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    return run_entrypoint(sys.argv[1:])


if __name__ == "__main__":
    raise SystemExit(main())
