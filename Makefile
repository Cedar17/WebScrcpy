.PHONY: all prepare-apk clean format
APK_LIB := app/src/main/jniLibs/arm64-v8a/libwebscrcpy.so

all: prepare-apk
prepare-apk:
	@mkdir -p $(dir $(APK_LIB))
	GOOS=android GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o "$(APK_LIB)" .
clean:
	rm -f "$(APK_LIB)"
format:
	gofmt -w main.go scrcpy webservice
	npx --yes prettier@3.6.2 --write 'public/**/*.{js,html,css}' '!public/static/vendor/**' 'test/*.js' --single-quote --tab-width 4 --print-width 100 --no-bracket-spacing
