.PHONY: all prepare-apk clean
APK_LIB := app/src/main/jniLibs/arm64-v8a/libwebscrcpy.so

all: prepare-apk
prepare-apk:
	@mkdir -p $(dir $(APK_LIB))
	GOOS=android GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$(APK_LIB)" .
clean:
	rm -f "$(APK_LIB)"
