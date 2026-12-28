package io.github.cedar17.webscrcpy;

import android.content.Context;
import android.net.LocalServerSocket;
import android.net.LocalSocket;
import java.io.*;
import java.nio.ByteBuffer;
import java.security.SecureRandom;
import java.util.*;

final class Capture {
    interface Sink { void send(byte[] packet) throws IOException; }
    private final Context context;
    private final List<LocalSocket> channels = new ArrayList<>();
    private LocalServerSocket listener;
    private Process process;
    private volatile OutputStream control;
    private volatile boolean closed;

    Capture(Context context) { this.context = context; }

    private static int number(Map<String,String> p, String key, int fallback, int min, int max) {
        int n = Integer.parseInt(p.getOrDefault(key,Integer.toString(fallback)));
        if (n < min || n > max) throw new IllegalArgumentException(key);
        return n;
    }

    static List<String> options(Map<String,String> p) {
        String codec = p.getOrDefault("codec","h265");
        if (!codec.matches("h26[45]")) throw new IllegalArgumentException("codec");
        List<String> args = new ArrayList<>(Arrays.asList("send_device_meta=false","audio_codec=opus",
            "clipboard_autosync=false","video_codec=" + codec,"audio=" + "1".equals(p.get("audio")),
            "control=" + "1".equals(p.get("control")),
            "video_bit_rate=" + number(p,"rate",4000,1,2147483)*1000,
            "max_fps=" + number(p,"fps",120,0,1000),"max_size=" + number(p,"size",3840,0,65535)));
        for (String key : Arrays.asList("video_encoder","video_codec_options","new_display")) {
            String value = p.get(key);
            if (value == null || (value.isEmpty() && !key.equals("new_display"))) continue;
            if (value.length() > 512 || !value.matches(key.equals("new_display")
                    ? "([0-9]+x[0-9]+)?(/[0-9]+)?" : "[a-zA-Z0-9_.:=,+/@-]+"))
                throw new IllegalArgumentException(key);
            args.add(key + "=" + value);
        }
        return args;
    }

    private static String quoted(String value) { return "'" + value.replace("'","'\\''") + "'"; }

    void open(List<String> args, Sink sink, Runnable lost) throws IOException {
        String id = String.format(Locale.ROOT,"%08x",new SecureRandom().nextInt() & Integer.MAX_VALUE);
        String command = "exec " + quoted(context.getApplicationInfo().nativeLibraryDir + "/liblaunch.so")
            + " " + quoted(context.getPackageCodePath()) + " / com.genymobile.scrcpy.Server 5.0.1 scid=" + id
            + " " + String.join(" ",args);
        Process child;
        LocalServerSocket server;
        synchronized (this) {
            if (closed) throw new IOException("closed");
            listener = server = new LocalServerSocket("scrcpy_" + id);
            process = child = new ProcessBuilder("su","-c",command).redirectErrorStream(true).start();
        }
        String tag = "[" + id + "] ";
        Host.log(tag + "启动采集 " + String.join(" ",args));
        new Thread(() -> {
            try (BufferedReader logs = new BufferedReader(new InputStreamReader(child.getInputStream()))) {
                String line;
                while ((line = logs.readLine()) != null) Host.log(tag + line);
                int exit = child.waitFor();
                Host.log(tag + "采集退出 code=" + exit + " closed=" + closed);
            } catch (Exception e) { if (!closed) Host.log(e.toString()); }
            if (!closed) lost.run();
        },"scrcpy").start();

        LocalSocket video = accept(server);
        LocalSocket audio = args.contains("audio=true") ? accept(server) : null;
        LocalSocket input = args.contains("control=true") ? accept(server) : null;
        synchronized (this) {
            server.close();
            listener = null;
            if (closed) throw new IOException("closed");
        }
        if (input != null) control = input.getOutputStream();
        pump(video,1,packet -> {
            if (packet[0] == 0) {
                ByteBuffer size = ByteBuffer.wrap(packet);
                Host.log(tag + "视频尺寸 " + size.getInt(1) + "×" + size.getInt(5));
            }
            sink.send(packet);
        },lost);
        if (audio != null) pump(audio,2,sink,lost);
        if (input != null) pump(input,3,sink,lost);
    }

    private LocalSocket accept(LocalServerSocket server) throws IOException {
        LocalSocket socket = server.accept();
        synchronized (this) {
            if (!closed && socket.getPeerCredentials().getUid() == 2000) {
                channels.add(socket);
                return socket;
            }
            socket.close();
            throw new IOException("Unexpected local peer");
        }
    }

    private void pump(LocalSocket socket,int kind,Sink sink,Runnable lost) {
        new Thread(() -> {
            try (DataInputStream in = new DataInputStream(new BufferedInputStream(socket.getInputStream()))) {
                if (kind == 3) device(in,sink);
                else media(in,kind,sink);
            } catch (IOException e) {
                if (closed) return;
                if (kind == 2) {
                    try { sink.send(new byte[]{4}); return; } catch (IOException ignored) {}
                }
                lost.run();
            }
        },"channel-" + kind).start();
    }

    // Preserve the scrcpy PTS and flags. Session headers carry dimensions instead of a payload.
    static void media(DataInputStream in,int kind,Sink sink) throws IOException {
        int codec = in.readInt();
        if (kind == 2 && codec <= 1) { sink.send(new byte[]{4}); return; }
        if (codec <= 1) throw new IOException("no video");
        while (true) {
            long pts = in.readLong();
            int length = in.readInt();
            if (pts < 0) {
                sink.send(ByteBuffer.allocate(9).put((byte)0).putInt((int)pts).putInt(length).array());
                continue;
            }
            if (length < 0 || length > (20 << 20)) throw new IOException("media length");
            byte[] packet = new byte[9 + length];
            ByteBuffer.wrap(packet).put((byte)kind).putLong(pts);
            in.readFully(packet,9,length);
            sink.send(packet);
        }
    }

    static void device(DataInputStream in,Sink sink) throws IOException {
        while (true) {
            switch (in.readUnsignedByte()) {
                case 0:
                    int size = in.readInt();
                    if (size < 0 || size > 262144) throw new IOException("clipboard length");
                    byte[] data = new byte[size+1];
                    data[0] = 3;
                    in.readFully(data,1,size);
                    sink.send(data);
                    break;
                case 1: in.readLong(); break;
                case 2: in.readShort(); in.readFully(new byte[in.readUnsignedShort()]); break;
                default: throw new IOException("device message");
            }
        }
    }

    static boolean valid(byte[] b) {
        int n = b.length;
        if (n == 0 || n > 262144) return false;
        ByteBuffer buf = ByteBuffer.wrap(b);
        switch (b[0]) {
            case 0: return n == 14;
            case 2: return n == 32 && buf.getShort(18) != 0 && buf.getShort(20) != 0;
            case 3: return n == 21 && buf.getShort(9) != 0 && buf.getShort(11) != 0;
            case 8: case 10: return n == 2;
            case 9: return n >= 14 && buf.getInt(10) == n-14;
            case 11: case 17: return n == 1;
            case 12:
                if (n < 10) return false;
                int i = 8 + (b[7] & 255);
                return i+2 <= n && buf.getChar(i) == n-i-2;
            case 13: return n >= 5 && buf.getChar(3) == n-5;
            case 14: return n == 3;
            default: return false;
        }
    }

    void input(byte[] packet) throws IOException {
        if (control != null && !closed && valid(packet)) control.write(packet);
    }

    synchronized boolean close() {
        if (closed) return false;
        closed = true;
        if (listener != null) {
            // Unblock accept even if the child exited before connecting every channel.
            try { android.system.Os.shutdown(listener.getFileDescriptor(),android.system.OsConstants.SHUT_RDWR); }
            catch (android.system.ErrnoException ignored) {}
            try { listener.close(); } catch (IOException ignored) {}
        }
        for (LocalSocket socket : channels) {
            try { socket.shutdownInput(); } catch (IOException ignored) {}
            try { socket.close(); } catch (IOException ignored) {}
        }
        if (process != null) process.destroy();
        return true;
    }
}
