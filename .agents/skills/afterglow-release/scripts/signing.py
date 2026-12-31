"""Check the release identity before building and sign only staged copies."""

import hashlib
import re
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

DIRECTORY = Path.home() / ".local/share/afterglow-signing"
SIGNER = DIRECTORY / "bin/rcodesign"
IDENTITY = DIRECTORY / "release.p12"
PIN = Path(__file__).resolve().parents[1] / "certificate.sha256"
SERVICE = "dev.liangmi.Afterglow.release"


def _fingerprint():
    value = PIN.read_text().strip()
    if not re.fullmatch("[0-9a-f]{64}", value):
        raise ValueError(f"Invalid signing certificate fingerprint in {PIN}")
    return value


def _signing_password():
    if not SIGNER.is_file() or not IDENTITY.is_file():
        raise ValueError(f"Restore the release signing tools and identity in {DIRECTORY}")
    fingerprint = _fingerprint()
    password = subprocess.check_output(
        ["/usr/bin/security", "find-generic-password", "-s", SERVICE, "-a", fingerprint, "-w"]
    )
    pem = subprocess.check_output(
        ["/usr/bin/openssl", "pkcs12", "-in", IDENTITY, "-nokeys", "-clcerts", "-passin", "stdin"],
        input=password,
    )
    der = subprocess.check_output(["/usr/bin/openssl", "x509", "-outform", "der"], input=pem)
    if hashlib.sha256(der).hexdigest() != fingerprint:
        raise ValueError(f"Release certificate in {IDENTITY} does not match {PIN}")
    subprocess.run(["/usr/bin/openssl", "x509", "-noout", "-checkend", "0"], input=pem, check=True)
    return password


def verify_signature(app):
    subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", app], check=True)
    with TemporaryDirectory() as temp:
        prefix = Path(temp) / "cert"
        requirement = subprocess.check_output(
            ["/usr/bin/codesign", "-d", "-r-", f"--extract-certificates={prefix}", app],
            text=True,
        ).strip()
        leaf = Path(temp) / "cert0"
        cert = leaf.read_bytes() if leaf.exists() else b""
    if not cert or hashlib.sha256(cert).hexdigest() != _fingerprint():
        raise ValueError(f"Expected the pinned Afterglow release certificate at {app}")

    # macOS represents the certificate in its designated requirement with SHA-1.
    anchor = hashlib.sha1(cert).hexdigest()
    expected = (
        f'designated => identifier "dev.liangmi.Afterglow" and certificate root = H"{anchor}"'
    )
    if requirement != expected:
        raise ValueError(f"Unexpected Afterglow designated requirement: {requirement}")


def sign(app):
    # Keep credentials off the command line and ignore local rcodesign configuration.
    subprocess.run(
        [
            SIGNER,
            "-C", "/dev/null",
            "sign",
            "--timestamp-url", "none",
            "--p12-file", IDENTITY,
            "--p12-password-file", "/dev/stdin",
            app,
        ],
        input=_signing_password(),
        env={},
        check=True,
    )
    verify_signature(app)


if __name__ == "__main__":
    try:
        _signing_password()
        print(f"Verified Afterglow release certificate SHA-256 {_fingerprint()}")
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
