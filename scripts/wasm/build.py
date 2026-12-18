"""Run with Emscripten 7.0.5, CMake and Ninja active. Uses the JSBSim 1.3.3 source distribution."""
import hashlib
import pathlib
import subprocess
import tarfile
import tempfile
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
SOURCE = "https://files.pythonhosted.org/packages/65/27/c6f559211725522466543c8ee493eb374776eb654c2ac25523223078f9f3/jsbsim-1.3.3.tar.gz"
SHA = "7b2b1f5dc3728f9c5fd98dc95da23c0b12fc31306142373f6d612ebf1a49f899"

with tempfile.TemporaryDirectory() as tmp:
    def run(*args):
        subprocess.run(args, cwd=tmp, check=True)

    archive = pathlib.Path(tmp) / "jsbsim.tar.gz"
    urllib.request.urlretrieve(SOURCE, archive)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA:
        raise ValueError("JSBSim source digest mismatch")
    with tarfile.open(archive) as package:
        package.extractall(tmp, filter="data")
    run("emcmake", "cmake", "-G", "Ninja", "-S", "jsbsim-1.3.3", "-B", "out",
        "-DSKBUILD=ON", "-DBUILD_PYTHON_MODULE=OFF", "-DBUILD_DOCS=OFF",
        "-DCMAKE_BUILD_TYPE=Release", "-DCMAKE_CXX_FLAGS=-fwasm-exceptions")
    run("cmake", "--build", "out", "--target", "libJSBSim", "-j", "6")
    model = ROOT / "flight_models/rascal110"
    run("em++", ROOT / "scripts/wasm/rascal.cpp", "out/src/libJSBSim.a", "-Ijsbsim-1.3.3/src",
        "-std=c++17", "-O3", "-fwasm-exceptions", "-sMODULARIZE", "-sEXPORT_ES6",
        "-sALLOW_MEMORY_GROWTH", "-sEXPORTED_RUNTIME_METHODS=HEAPF64",
        "--embed-file", (model / "aircraft").as_posix()+"@/aircraft",
        "--embed-file", (model / "engine").as_posix()+"@/engine",
        "-o", ROOT / "public/fdm/jsbsim.mjs")
