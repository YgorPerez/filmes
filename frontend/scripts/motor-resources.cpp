// Windows-only launcher for the 30 s control. Run from the workspace root.
// The suspended Node process enters our unnamed job before any child starts.
#include <windows.h>
#include <psapi.h>
#include <cstdio>
#include <cstdlib>
#include <string>

static void require(bool ok) {
    if (!ok) {
        fprintf(stderr, "meter failed %lu\n", GetLastError());
        exit(1);
    }
}

static double ticks(FILETIME t) {
    return double(t.dwHighDateTime) * 4294967296.0 + t.dwLowDateTime;
}

struct Counters {
    double cpu, idle, capacity;
};

static Counters readCounters(HANDLE job) {
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION stats{};
    require(QueryInformationJobObject(job, JobObjectBasicAccountingInformation,
                                      &stats, sizeof(stats), nullptr));
    FILETIME idle, kernel, user;
    require(GetSystemTimes(&idle, &kernel, &user));
    return {double(stats.TotalKernelTime.QuadPart + stats.TotalUserTime.QuadPart),
            ticks(idle), ticks(kernel) + ticks(user)};
}

struct Meter {
    Counters initial{};
    double peak = 0, sum = 0, hostSum = 0;
    unsigned count = 0, minProcesses = 256, maxProcesses = 0;

    void sample(HANDLE job) {
        alignas(JOBOBJECT_BASIC_PROCESS_ID_LIST) BYTE buffer[4096]{};
        auto ids = reinterpret_cast<JOBOBJECT_BASIC_PROCESS_ID_LIST*>(buffer);
        require(QueryInformationJobObject(job, JobObjectBasicProcessIdList, ids,
                                         sizeof(buffer), nullptr));
        double bytes = 0;
        unsigned processes = 0;
        for (DWORD i = 0; i < ids->NumberOfProcessIdsInList; i++) {
            HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE,
                                   DWORD(ids->ProcessIdList[i]));
            if (!p && GetLastError() == ERROR_INVALID_PARAMETER) continue;
            require(p != nullptr);
            BOOL member = FALSE;
            require(IsProcessInJob(p, job, &member));
            if (member) {
                PROCESS_MEMORY_COUNTERS m{};
                require(GetProcessMemoryInfo(p, &m, sizeof(m)));
                bytes += m.WorkingSetSize;
                processes++;
            }
            CloseHandle(p);
        }
        require(processes >= 2);
        MEMORYSTATUSEX memory{};
        memory.dwLength = sizeof(memory);
        require(GlobalMemoryStatusEx(&memory));
        hostSum += double(memory.ullTotalPhys - memory.ullAvailPhys);
        sum += bytes;
        if (bytes > peak) peak = bytes;
        if (processes < minProcesses) minProcesses = processes;
        if (processes > maxProcesses) maxProcesses = processes;
        count++;
    }

    void report(HANDLE job) {
        auto end = readCounters(job);
        double capacity = end.capacity - initial.capacity;
        require(capacity > 0 && count);
        double own = (end.cpu - initial.cpu) * 100 / capacity;
        double busy = 100 - (end.idle - initial.idle) * 100 / capacity;
        printf("samples %u processes %u-%u cpuSeconds %.3f jobPct %.3f hostPct %.3f "
               "otherPct %.3f meanWorkingSetMiB %.2f peakWorkingSetMiB %.2f "
               "meanHostUsedMiB %.2f\n", count, minProcesses, maxProcesses,
               (end.cpu - initial.cpu) / 1e7, own, busy, busy - own,
               sum / count / 1048576, peak / 1048576, hostSum / count / 1048576);
    }
};

int wmain(int argc, wchar_t** argv) {
    require(argc == 2 && !wcschr(argv[1], L'"'));
    HANDLE job = CreateJobObjectW(nullptr, nullptr);
    require(job != nullptr);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    require(SetInformationJobObject(job, JobObjectExtendedLimitInformation,
                                   &limits, sizeof(limits)));
    SECURITY_ATTRIBUTES sa{sizeof(sa), nullptr, TRUE};
    HANDLE reader, writer;
    require(CreatePipe(&reader, &writer, &sa, 0));
    require(SetHandleInformation(reader, HANDLE_FLAG_INHERIT, 0));
    STARTUPINFOW si{};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
    si.hStdOutput = writer;
    si.hStdError = GetStdHandle(STD_ERROR_HANDLE);
    PROCESS_INFORMATION child{};
    std::wstring command = L"node frontend/scripts/motor-pilot.ts \"";
    command += argv[1];
    command += L"\" --resources --window";
    require(CreateProcessW(nullptr, command.data(), nullptr, nullptr, TRUE,
                           CREATE_NO_WINDOW | CREATE_SUSPENDED, nullptr, nullptr, &si, &child));
    if (!AssignProcessToJobObject(job, child.hProcess)) {
        TerminateProcess(child.hProcess, 1);
        require(false);
    }
    require(ResumeThread(child.hThread) != DWORD(-1));
    CloseHandle(child.hThread);
    CloseHandle(writer);
    Meter meter;
    std::string line;
    char c;
    DWORD n;
    unsigned reports = 0;
    while (ReadFile(reader, &c, 1, &n, nullptr) && n) {
        if (c == '\r') continue;
        if (c != '\n') { line += c; continue; }
        if (line != "sample") puts(line.c_str());
        if (line == "measure HTML" || line == "measure Motor") {
            meter = Meter{};
            meter.initial = readCounters(job);
            meter.sample(job);
        } else if (line == "sample") meter.sample(job);
        else if (line == "end") { meter.report(job); reports++; }
        fflush(stdout);
        line.clear();
    }
    require(WaitForSingleObject(child.hProcess, 10000) == WAIT_OBJECT_0);
    DWORD code;
    require(GetExitCodeProcess(child.hProcess, &code));
    CloseHandle(child.hProcess);
    CloseHandle(reader);
    CloseHandle(job);
    return code == 0 && reports == 2 ? 0 : 1;
}
