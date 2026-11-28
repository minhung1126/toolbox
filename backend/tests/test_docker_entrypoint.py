import logging
import os
import stat
from pathlib import Path
from types import SimpleNamespace

import pytest

from backend.app import docker_entrypoint


def _make_stat(mode: int, uid: int, gid: int) -> os.stat_result:
    return os.stat_result((mode, 0, 0, 1, uid, gid, 0, 0, 0, 0))


def test_entrypoint_repairs_root_owned_data_dir_and_drops_privileges(tmp_path: Path):
    data_dir = tmp_path / "data"
    nested_dir = data_dir / "nested"
    nested_dir.mkdir(parents=True)
    secrets_file = data_dir / ".secrets.json"
    secrets_file.write_text('{"secret_key": "k"}', encoding="utf-8")
    nested_file = nested_dir / "state.json"
    nested_file.write_text("{}", encoding="utf-8")

    # Simulate legacy root-owned 0600 files and 0555 dir mode on Linux bind mount
    fake_stats = {
        data_dir: _make_stat(stat.S_IFDIR | 0o555, 0, 0),
        secrets_file: _make_stat(stat.S_IFREG | 0o600, 0, 0),
        nested_dir: _make_stat(stat.S_IFDIR | 0o755, 10001, 10001),
        nested_file: _make_stat(stat.S_IFREG | 0o600, 0, 0),
    }
    chown_calls: list[tuple[Path, int, int, bool]] = []
    chmod_calls: list[tuple[Path, int]] = []
    privilege_ops: list[tuple[str, object]] = []
    state = {"uid": 0, "euid": 0, "gid": 0, "egid": 0, "groups": [0]}
    exec_calls: list[tuple[str, list[str]]] = []
    env: dict[str, str] = {"HOME": "/root"}

    def fake_lstat(path: Path) -> os.stat_result:
        return fake_stats[path]

    def fake_chown(path: Path, uid: int, gid: int, *, follow_symlinks: bool = True) -> None:
        chown_calls.append((path, uid, gid, follow_symlinks))

    def fake_chmod(path: Path, mode: int) -> None:
        chmod_calls.append((path, mode))

    def fake_initgroups(user: str, gid: int) -> None:
        privilege_ops.append(("initgroups", (user, gid)))
        state["groups"] = [gid]

    def fake_setgid(gid: int) -> None:
        privilege_ops.append(("setgid", gid))
        state["gid"] = gid
        state["egid"] = gid

    def fake_setuid(uid: int) -> None:
        privilege_ops.append(("setuid", uid))
        state["uid"] = uid
        state["euid"] = uid

    rc = docker_entrypoint.run_entrypoint(
        ["uvicorn", "backend.app.main:app"],
        data_dir=data_dir,
        geteuid_fn=lambda: state["euid"],
        getegid_fn=lambda: state["egid"],
        getuid_fn=lambda: state["uid"],
        getgid_fn=lambda: state["gid"],
        getgroups_fn=lambda: state["groups"],
        getpwnam_fn=lambda user: SimpleNamespace(pw_uid=10001, pw_gid=10001, pw_dir="/app"),
        lstat_fn=fake_lstat,
        chown_fn=fake_chown,
        chmod_fn=fake_chmod,
        initgroups_fn=fake_initgroups,
        setgid_fn=fake_setgid,
        setuid_fn=fake_setuid,
        access_fn=lambda _p, _m: True,
        execvp_fn=lambda prog, args: exec_calls.append((prog, args)),
        env=env,
    )

    assert rc == 0
    assert (data_dir, 10001, 10001, False) in chown_calls
    assert (secrets_file, 10001, 10001, False) in chown_calls
    assert (nested_file, 10001, 10001, False) in chown_calls
    # Already-owned directory does not require redundant chown
    assert (nested_dir, 10001, 10001, False) not in chown_calls
    # Directory lacking owner write/exec gets 0o700 added while file modes remain untouched
    assert chmod_calls == [(data_dir, 0o755)]
    assert privilege_ops == [
        ("initgroups", ("app", 10001)),
        ("setgid", 10001),
        ("setuid", 10001),
    ]
    assert state["euid"] == 10001
    assert state["egid"] == 10001
    assert env == {"HOME": "/app", "USER": "app", "LOGNAME": "app"}
    assert exec_calls == [("uvicorn", ["uvicorn", "backend.app.main:app"])]


def test_entrypoint_skips_symlinks_when_repairing_ownership(tmp_path: Path):
    data_dir = tmp_path / "data"
    link_dir = data_dir / "linked_dir"
    link_file = data_dir / "linked_secret.json"
    regular_file = data_dir / ".secrets.json"
    data_dir.mkdir()
    link_dir.mkdir()
    link_file.write_text("x", encoding="utf-8")
    regular_file.write_text("y", encoding="utf-8")

    fake_stats = {
        data_dir: _make_stat(stat.S_IFDIR | 0o755, 0, 0),
        link_dir: _make_stat(stat.S_IFLNK | 0o777, 0, 0),
        link_file: _make_stat(stat.S_IFLNK | 0o777, 0, 0),
        regular_file: _make_stat(stat.S_IFREG | 0o600, 0, 0),
    }
    chown_targets: list[Path] = []

    docker_entrypoint.ensure_data_dir_ownership(
        data_dir,
        10001,
        10001,
        lstat_fn=lambda p: fake_stats[p],
        chown_fn=lambda path, _u, _g, **_kw: chown_targets.append(path),
        chmod_fn=lambda _p, _m: None,
    )

    assert chown_targets == [data_dir, regular_file]


def test_entrypoint_non_root_executes_directly_and_warns_on_unreadable_secrets(tmp_path: Path, caplog):
    data_dir = tmp_path / "data"
    data_dir.mkdir()
    secrets_file = data_dir / ".secrets.json"
    secrets_file.write_text("{}", encoding="utf-8")

    exec_calls: list[tuple[str, list[str]]] = []
    chown_calls: list[Path] = []

    with caplog.at_level(logging.ERROR):
        rc = docker_entrypoint.run_entrypoint(
            ["uvicorn", "backend.app.main:app"],
            data_dir=data_dir,
            geteuid_fn=lambda: 10001,
            getegid_fn=lambda: 10001,
            lstat_fn=lambda p: _make_stat(stat.S_IFREG | 0o600, 0, 0) if p == secrets_file else os.lstat(p),
            chown_fn=lambda path, _u, _g, **_kw: chown_calls.append(path),
            access_fn=lambda path, _mode: path != secrets_file,
            execvp_fn=lambda prog, args: exec_calls.append((prog, args)),
        )

    assert rc == 0
    assert chown_calls == []
    assert exec_calls == [("uvicorn", ["uvicorn", "backend.app.main:app"])]
    assert "chown -R 10001:10001 ./data" in caplog.text


def test_entrypoint_continues_if_chown_raises_oserror_on_virtual_fs(tmp_path: Path, caplog):
    data_dir = tmp_path / "data"
    data_dir.mkdir()

    def failing_chown(path: Path, uid: int, gid: int, *, follow_symlinks: bool = True) -> None:
        raise PermissionError("Operation not permitted")

    with caplog.at_level(logging.WARNING):
        docker_entrypoint.ensure_data_dir_ownership(
            data_dir,
            10001,
            10001,
            lstat_fn=lambda _p: _make_stat(stat.S_IFDIR | 0o755, 0, 0),
            chown_fn=failing_chown,
            chmod_fn=lambda _p, _m: None,
        )

    assert "Could not change ownership" in caplog.text


def test_entrypoint_rejects_empty_command():
    assert docker_entrypoint.run_entrypoint([]) == 2


def test_drop_privileges_handles_setgroups_denied_only_when_no_root_group_remains():
    state = {"uid": 0, "euid": 0, "gid": 0, "egid": 0}

    def deny_initgroups(_user: str, _gid: int) -> None:
        raise PermissionError("setgroups denied")

    # Fails closed when gid 0 remains in supplementary groups
    with pytest.raises(RuntimeError, match="supplementary groups"):
        docker_entrypoint.drop_privileges(
            "app",
            10001,
            10001,
            "/app",
            initgroups_fn=deny_initgroups,
            getgroups_fn=lambda: [0],
            setgid_fn=lambda g: state.update(gid=g, egid=g),
            setuid_fn=lambda u: state.update(uid=u, euid=u),
            getuid_fn=lambda: state["uid"],
            geteuid_fn=lambda: state["euid"],
            getgid_fn=lambda: state["gid"],
            getegid_fn=lambda: state["egid"],
            env={},
        )

    # Succeeds when no privileged supplementary group exists
    env: dict[str, str] = {}
    docker_entrypoint.drop_privileges(
        "app",
        10001,
        10001,
        "/app",
        initgroups_fn=deny_initgroups,
        getgroups_fn=lambda: [10001],
        setgid_fn=lambda g: state.update(gid=g, egid=g),
        setuid_fn=lambda u: state.update(uid=u, euid=u),
        getuid_fn=lambda: state["uid"],
        geteuid_fn=lambda: state["euid"],
        getgid_fn=lambda: state["gid"],
        getegid_fn=lambda: state["egid"],
        env=env,
    )
    assert state == {"uid": 10001, "euid": 10001, "gid": 10001, "egid": 10001}
    assert env["HOME"] == "/app"
