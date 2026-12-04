"""A process's current and peak resident memory, read by its process id, for score_reader.py and
native/ocr/tests/eval_reads.py (which measures the helper with it, not Python).

  Linux    VmRSS and VmHWM of /proc/<pid>/status
  Windows  WorkingSetSize and PeakWorkingSetSize of K32GetProcessMemoryInfo (kernel32); the peak
           working set is what the design's memory targets use

Anywhere else, or when the numbers cannot be read, it raises OSError: never a zero.
"""
import os
import sys

MB = 1024.0 * 1024.0


def memory_mb(pid):
    """(current, peak) resident memory of process `pid`, in MB."""
    if sys.platform == "win32":
        now, peak = _windows(pid)
    elif sys.platform.startswith("linux"):
        now, peak = _linux(pid)
    else:
        raise OSError(f"no way to read a process's memory on {sys.platform}")
    if now <= 0 or peak <= 0:
        raise OSError(f"process {pid}'s memory read as {now} MB now and {peak} MB at its peak")
    return now, peak


def _linux(pid):
    got = {}
    with open(f"/proc/{pid}/status", encoding="utf-8", errors="replace") as f:
        for line in f:
            key, _, value = line.partition(":")
            if key in ("VmRSS", "VmHWM"):
                got[key] = int(value.split()[0]) / 1024.0  # kB
    if len(got) != 2:
        raise OSError(f"no VmRSS and VmHWM in /proc/{pid}/status")
    return got["VmRSS"], got["VmHWM"]


def _windows(pid):
    import ctypes
    from ctypes import wintypes

    class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
        _fields_ = [
            ("cb", wintypes.DWORD),
            ("PageFaultCount", wintypes.DWORD),
            ("PeakWorkingSetSize", ctypes.c_size_t),
            ("WorkingSetSize", ctypes.c_size_t),
            ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
            ("QuotaPagedPoolUsage", ctypes.c_size_t),
            ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
            ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
            ("PagefileUsage", ctypes.c_size_t),
            ("PeakPagefileUsage", ctypes.c_size_t),
        ]

    PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
    PROCESS_VM_READ = 0x0010
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    k32.OpenProcess.restype = wintypes.HANDLE
    k32.K32GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESS_MEMORY_COUNTERS), wintypes.DWORD]
    k32.K32GetProcessMemoryInfo.restype = wintypes.BOOL
    k32.CloseHandle.argtypes = [wintypes.HANDLE]
    k32.CloseHandle.restype = wintypes.BOOL

    handle = k32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, False, pid)
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        c = PROCESS_MEMORY_COUNTERS()
        c.cb = ctypes.sizeof(c)
        if not k32.K32GetProcessMemoryInfo(handle, ctypes.byref(c), c.cb):
            raise ctypes.WinError(ctypes.get_last_error())
    finally:
        k32.CloseHandle(handle)
    return c.WorkingSetSize / MB, c.PeakWorkingSetSize / MB


if __name__ == "__main__":
    print(memory_mb(int(sys.argv[1]) if len(sys.argv) > 1 else os.getpid()))
