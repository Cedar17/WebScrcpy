.PHONY: all ci prepare-apk clean
DIST_DIR ?= dist
APK_LIB := app/src/main/jniLibs/arm64-v8a/libwebscrcpy.so
MAIN_OUT := $(DIST_DIR)/webscrcpy-android-arm64

all: ci
ci:
	@mkdir -p $(dir $(MAIN_OUT))
	GOOS=android GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$(MAIN_OUT)" .
prepare-apk: ci
	install -D -m 755 "$(MAIN_OUT)" "$(APK_LIB)"

clean:
	rm -rf $(DIST_DIR)
