// Preserve UHID access when scrcpy switches to the Android shell UID.
#include <grp.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc < 4 || getuid() != 0) return 1;
    struct stat info;
    int n = getgroups(0, NULL);
    if (n >= 0 && stat("/dev/uhid", &info) == 0) {
        gid_t *groups = calloc(n + 1, sizeof(gid_t));
        if (groups && getgroups(n, groups) == n) {
            groups[n] = info.st_gid ? info.st_gid : 3011;
            if (setgroups(n + 1, groups)) perror("UHID");
        }
        free(groups);
    }
    if (setenv("CLASSPATH", argv[1], 1)) return 1;
    argv[1] = "/system/bin/app_process64";
    execv(argv[1], argv + 1);
    perror("app_process64");
    return 1;
}
