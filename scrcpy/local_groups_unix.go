//go:build linux || android

package scrcpy

import (
	"os"
	"slices"
	"syscall"
)

// Preserve supplementary groups, especially /dev/uhid after scrcpy drops privileges.
func localServerGroups() []uint32 {
	groups := []uint32{0}
	if current, err := os.Getgroups(); err == nil {
		for _, g := range current {
			if !slices.Contains(groups, uint32(g)) {
				groups = append(groups, uint32(g))
			}
		}
	}
	gid := uint32(aidUHID)
	if fi, err := os.Stat(uhidDevice); err == nil {
		if st, ok := fi.Sys().(*syscall.Stat_t); ok && st.Gid != 0 {
			gid = st.Gid
		}
	}
	if !slices.Contains(groups, gid) {
		groups = append(groups, gid)
	}
	return groups
}

// localSysProcAttr keeps uid/gid 0 and the supplementary groups gathered above.
func localSysProcAttr(groups []uint32) *syscall.SysProcAttr {
	return &syscall.SysProcAttr{
		Credential: &syscall.Credential{
			Uid:    0,
			Gid:    0,
			Groups: groups,
		},
	}
}
