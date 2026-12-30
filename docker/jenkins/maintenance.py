"""Bound build storage on the isolated Jenkins Docker daemon after promotion."""
import os
import re
import shutil
import subprocess


CI_HOST = "tcp://docker:2376"
CERTS = "/certs/client"
COMPONENTS = ("backend", "frontend")
RELEASE = re.compile(r"b([1-9][0-9]*)-[0-9a-f]{12}")
KEEP_BUILDS = 3
GB = 1_000_000_000


def require_ci_endpoint(env):
    if env.get("DOCKER_HOST") != CI_HOST or env.get("DOCKER_TLS_VERIFY") != "1":
        raise ValueError("CI Docker TLS endpoint required; production Docker is not supported")
    overrides = ("DOCKER_CONTEXT", "BUILDX_BUILDER", "BUILDKIT_HOST", "BUILDX_CONFIG")
    if env.get("DOCKER_CERT_PATH") != CERTS or any(env.get(key) for key in overrides):
        raise ValueError("Unexpected CI Docker certificate path, context or builder override")


def report_space(workspace, phase):
    try:
        free = shutil.disk_usage(workspace).free
    except OSError as error:
        print(f"WARNING: Cannot measure free space {phase}: {error}")
        return None
    print(f"CI workspace filesystem {phase}: {free / GB:.2f} GB free")
    if free < 10 * GB:
        print("WARNING: Less than 10 GB free on the CI workspace filesystem.")
    return free


def _docker(*args):
    # The agent also has a deployment socket. Pin every command to the CI TLS client.
    command = ["docker", "--host", CI_HOST, "--tlsverify", f"--tlscacert={CERTS}/ca.pem",
               f"--tlscert={CERTS}/cert.pem", f"--tlskey={CERTS}/key.pem", *args]
    return subprocess.run(command, check=True, text=True, stdout=subprocess.PIPE,
                          timeout=180).stdout.strip()


def _old_tags(tags, current):
    obsolete = []
    for component in COMPONENTS:
        prefix = f"my-tools-{component}:"
        builds = {}
        for tag in tags:
            if not tag.startswith(prefix):
                continue
            match = RELEASE.fullmatch(tag[len(prefix):])
            if match:
                number = int(match[1])
                if number in builds or number > current:
                    raise ValueError("Ambiguous or newer CI builds found")
                builds[number] = tag
        if current not in builds:
            raise ValueError("Missing labeled CI image for the promoted build")
        obsolete.extend(builds[n] for n in sorted(builds, reverse=True)[KEEP_BUILDS:])
    return obsolete


def _verified_targets(data):
    require_ci_endpoint(os.environ)
    release = RELEASE.fullmatch(data["release"])
    if not release or release[1] != os.environ.get("BUILD_NUMBER"):
        raise ValueError("Expected the current Jenkins build")
    if _docker("container", "ls", "--all", "--quiet"):
        raise ValueError("Expected an idle CI daemon without running or stopped containers")

    tags = _docker("image", "ls", "--filter", "label=com.bervan.release",
                   "--format", "{{.Repository}}:{{.Tag}}").splitlines()
    images = {image["component"]: image for image in data["images"]}
    if len(data["images"]) != len(COMPONENTS) or set(images) != set(COMPONENTS):
        raise ValueError("Incomplete promoted release")
    for component, image in images.items():
        tag = f"my-tools-{component}:{data['release']}"
        if (image["tag"] != tag or tag not in tags or
                not re.fullmatch(r"sha256:[0-9a-f]{64}", image["id"]) or
                _docker("image", "inspect", "--format", "{{.Id}}", tag) != image["id"]):
            raise ValueError(f"Unverified promoted {component} image")
    return _old_tags(tags, int(release[1]))


def maintain(workspace, data):
    """Best effort only. Never fall back to a broader cleanup on failure."""
    before = report_space(workspace, "before maintenance")
    if before is None:
        return
    try:
        tags = _verified_targets(data)
        if tags:
            # Several builds can share an image ID. Remove only exact build tags.
            print(f"Removing {len(tags)} superseded CI tags: {' '.join(tags)}", flush=True)
            _docker("image", "rm", "--no-prune", *tags)
        print("CI builder cache target: 5 GB", flush=True)
        print(_docker("buildx", "prune", "--builder", "default", "--max-used-space", "5GB", "--force"))
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError) as error:
        print(f"WARNING: CI maintenance stopped: {error}")
    after = report_space(workspace, "after maintenance")
    if after is not None:
        print(f"Net change in free space: {(after - before) / GB:+.2f} GB")
