// macOS physical footprint. Sample the individual processes in one pass.
// A short-lived Git helper may disappear between the process listing and here.
#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>
int main(int argc, char **argv) {
    for (int i = 1; i < argc; i++) {
        int pid = atoi(argv[i]);
        if (pid <= 0) return 1;
        struct rusage_info_v0 u = {0};
        if (proc_pid_rusage(pid, RUSAGE_INFO_V0, (rusage_info_t *)&u) == 0)
            printf("%d %llu\n", pid, (unsigned long long)u.ri_phys_footprint);
    }
    return 0;
}
