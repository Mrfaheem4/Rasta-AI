from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path

defaultOutput = Path(__file__).resolve().parents[1] / "outputs"
outputDirectory = ContextVar("outputDirectory", default=defaultOutput)
writtenFiles = ContextVar("writtenFiles", default=None)


@contextmanager
def collectOutputs(directory):
    files = set()
    directoryToken = outputDirectory.set(directory)
    filesToken = writtenFiles.set(files)
    try:
        yield files
    finally:
        writtenFiles.reset(filesToken)
        outputDirectory.reset(directoryToken)


def recordOutput(path):
    files = writtenFiles.get()
    if files is not None:
        files.add(path)
