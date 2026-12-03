"""Prepare the extension payload for the existing Windows installer."""
from pathlib import Path
import argparse
import json
import os
import re
import stat
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "AENural_Premiere_0.6.10"
OUTPUT = ROOT / "premiere-release" / "payload.zip"
EXTENSIONS = set(".js .jsx .css .html .xml .json .py .txt .md .ps1 .bat .svg .png .jpg .jpeg .webp .ttf .otf .woff .woff2 .mogrt .epr".split())
RUNTIME = set("bootstrap.py converter.py languages.json requirements.txt server.py silence.py".split())
VERSION_FILES = {"CSXS/manifest.xml", "js/studio.js", "runtime/bootstrap.py", "runtime/server.py"}


def add_file(archive, path, version):
    name = path.relative_to(ROOT).as_posix()
    if path.relative_to(SOURCE).as_posix() in VERSION_FILES:
        source = path.read_text(encoding="utf-8-sig")
        archive.writestr(name, source.replace("0.6.10", version))
    else:
        archive.write(path, name)


def add_folder(archive, folder, version):
    archive.mkdir(folder.relative_to(ROOT).as_posix())
    for path in sorted(folder.iterdir()):
        if path.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            continue
        if path.is_dir():
            add_folder(archive, path, version)
        elif path.suffix.lower() in EXTENSIONS and path.name not in {"local-testing.js", "free-plan.js"}:
            add_file(archive, path, version)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", default="0.6.10")
    parser.add_argument("--publisher-subject", help="Authenticode certificate subject for signed updates")
    parser.add_argument("--build-setup", action="store_true")
    parser.add_argument("--zip", action="store_true", help="Put the single Windows installer in a distribution ZIP")
    args = parser.parse_args()
    if not re.fullmatch(r"\d+\.\d+\.\d+", args.version):
        parser.error("Use a three-part release version.")
    config = json.loads((SOURCE / "hub.config.json").read_text(encoding="utf-8-sig"))
    config["version"] = args.version
    if args.publisher_subject is not None:
        config["publisherSubject"] = args.publisher_subject
    OUTPUT.parent.mkdir(exist_ok=True)
    candidate = OUTPUT.with_suffix(".tmp")
    html = (SOURCE / "index.html").read_text(encoding="utf-8-sig")
    html = html.replace('<script src="dev/live.js"></script>', "")
    frontend = sorted(set(re.findall(r'(?:src|href)="((?:css|js)/[^"]+)"', html)))
    with zipfile.ZipFile(candidate, "w", zipfile.ZIP_DEFLATED) as archive:
        for name in ("assets", "CSXS", "jsx", "mogrts", "presets", "tools"):
            add_folder(archive, SOURCE / name, args.version)
        archive.writestr(f"{SOURCE.name}/hub.config.json", json.dumps(config, indent=2) + "\n")
        for name in frontend:
            add_file(archive, SOURCE / name, args.version)
        for name in sorted(RUNTIME):
            path = SOURCE / "runtime" / name
            add_file(archive, path, args.version)
        assert not re.search(r"local-testing\.js|free-plan\.js|dev/live\.js|test build|dev ·", html, re.I)
        archive.writestr(f"{SOURCE.name}/index.html", html)
    with zipfile.ZipFile(candidate) as archive:
        assert archive.testzip() is None
        for name in ("presets/audio.wav.epr", "js/account.js", "runtime/bootstrap.py", "tools/install-windows.ps1"):
            assert archive.getinfo(f"{SOURCE.name}/{name}").file_size > 0
    candidate.replace(OUTPUT)
    print(OUTPUT)
    if args.build_setup or args.zip:
        executable = build_setup(args.version)
        if args.zip:
            distribution = executable.with_suffix(".zip")
            with zipfile.ZipFile(distribution, "w", zipfile.ZIP_DEFLATED) as archive:
                archive.write(executable, executable.name)
            with zipfile.ZipFile(distribution) as archive:
                if archive.testzip() is not None:
                    raise RuntimeError("Distribution ZIP verification failed.")
            print(distribution)


def build_setup(version):
    build = ROOT / "premiere-v0610" / "build"
    setup = OUTPUT.parent / "Setup.cs"
    worker = OUTPUT.parent / "install.ps1"
    setup_text = (build / "Setup.cs").read_text(encoding="utf-8-sig")
    setup.write_text(setup_text.replace("Premiere 0.6.10 Setup", f"Premiere {version} Setup")
                     .replace('AddLabel("v0.6.10"', f'AddLabel("v{version}"')
                     .replace('ReleaseVersion="0.6.10"', f'ReleaseVersion="{version}"'), encoding="utf-8-sig")
    worker_text = (build / "install.ps1").read_text(encoding="utf-8-sig")
    worker.write_text(worker_text.replace("$health.version -ne '0.6.10'", f"$health.version -ne '{version}'"),
                      encoding="utf-8-sig")
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    executable = OUTPUT.parent / f"AE-Nural-Premiere-Setup-{version}.exe"
    subprocess.run([
        str(compiler), "/nologo", "/target:winexe", f"/out:{executable}",
        f"/win32icon:{build / 'captions.ico'}",
        *[f"/reference:{name}.dll" for name in (
            "System.Windows.Forms", "System.Drawing", "System.Web.Extensions",
            "System.IO.Compression", "System.IO.Compression.FileSystem")],
        f"/resource:{OUTPUT},payload.zip", f"/resource:{worker},install.ps1",
        f"/resource:{build / 'captions.ico'},captions.ico", f"/resource:{build / 'brand-logo.png'},brand-logo.png",
        str(setup),
    ], check=True)
    subprocess.run([str(executable), "--verify"], check=True, creationflags=subprocess.CREATE_NO_WINDOW)
    print(executable)
    return executable


if __name__ == "__main__":
    main()
