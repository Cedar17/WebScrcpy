package io.github.cedar17.webscrcpy;

import android.content.Context;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.os.SystemClock;
import fi.iki.elonen.NanoWSD;
import fi.iki.elonen.NanoHTTPD.Response.Status;
import fi.iki.elonen.NanoWSD.WebSocketFrame.CloseCode;
import java.io.*;
import java.net.Socket;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import org.json.*;

final class Gateway extends NanoWSD {
    private final Context context;
    private final String pin;
    private final Map<String,Long> tickets = new ConcurrentHashMap<>();
    private final AtomicReference<Link> owner = new AtomicReference<>();
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private volatile boolean stopped;

    Gateway(Context context, String pin) {
        super(Host.PORT);
        this.context = context;
        this.pin = pin;
    }

    @Override protected ClientHandler createClientHandler(Socket socket, InputStream in) {
        try { socket.setTcpNoDelay(true); } catch (IOException ignored) {}
        return super.createClientHandler(socket,in);
    }

    private boolean authorized(IHTTPSession request) {
        if (pin.isEmpty()) return true;
        String id = request.getCookies().read("session");
        return id != null && tickets.getOrDefault(id,0L) > SystemClock.elapsedRealtime();
    }

    private Response info(boolean unlocked) throws JSONException {
        JSONObject data = new JSONObject();
        data.put("locked",!unlocked);
        JSONArray palette = new JSONArray();
        for (int c : Home.palette(context)) palette.put(String.format("#%06x",c & 0xffffff));
        data.put("colors",palette);
        if (unlocked) {
            JSONArray avc = new JSONArray(), hevc = new JSONArray();
            boolean opus = false;
            for (MediaCodecInfo codec : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
                if (!codec.isEncoder()) continue;
                for (String mime : codec.getSupportedTypes()) {
                    if (mime.equals("video/avc")) avc.put(codec.getName());
                    if (mime.equals("video/hevc")) hevc.put(codec.getName());
                    if (mime.equals("audio/opus")) opus = true;
                }
            }
            data.put("h264",avc).put("h265",hevc).put("opus",opus && android.os.Build.VERSION.SDK_INT >= 30);
        }
        return newFixedLengthResponse(Status.OK,"application/json",data.toString());
    }

    @Override public Response serve(IHTTPSession request) {
        Map<String,String> headers = request.getHeaders();
        String route = request.getUri();
        boolean same = ("http://" + headers.get("host")).equals(headers.get("origin"));
        if (isWebsocketRequested(request)) {
            if (!same || !route.equals("/live") || stopped)
                return newFixedLengthResponse(Status.FORBIDDEN,MIME_PLAINTEXT,"Locked");
            return super.serve(request);
        }
        Response response;
        try {
            if (request.getMethod() == Method.POST && route.equals("/unlock")) {
                if (!same || !pin.equals(headers.get("x-pin")))
                    return newFixedLengthResponse(Status.FORBIDDEN,MIME_PLAINTEXT,"Locked");
                long now = SystemClock.elapsedRealtime();
                tickets.values().removeIf(t -> t <= now);
                String id = UUID.randomUUID().toString();
                tickets.put(id,now + 7200000);
                response = info(true);
                response.addHeader("Set-Cookie","session=" + id + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200");
            } else if (route.equals("/info")) {
                response = info(authorized(request));
            } else {
                if (route.equals("/")) route = "/index.html";
                if (!route.matches("/(index[.]html|style[.]css|(app|input|player|mux)[.]js)"))
                    return newFixedLengthResponse(Status.NOT_FOUND,MIME_PLAINTEXT,"404");
                String type = route.endsWith(".js") ? "application/javascript" :
                    route.endsWith(".css") ? "text/css" : "text/html";
                InputStream file = context.getAssets().open(route.substring(1));
                response = newFixedLengthResponse(Status.OK,type + "; charset=utf-8",file,file.available());
            }
            response.addHeader("Cache-Control","no-store");
            response.addHeader("X-Frame-Options","DENY");
            return response;
        } catch (Exception e) {
            Host.log(e.toString());
            return newFixedLengthResponse(Status.INTERNAL_ERROR,MIME_PLAINTEXT,"Error");
        }
    }

    @Override protected WebSocket openWebSocket(IHTTPSession request) { return new Link(request); }

    void shutdown() {
        stopped = true;
        Link current = owner.getAndSet(null);
        if (current != null) current.capture.close();
        stop();
        timer.shutdownNow();
    }

    // sendFrame serializes writes. NanoWSD writes the header byte by byte and
    // flushes at the end of each frame, so no packet waits for the next one.
    static final class MediaWriter {
        private BufferedOutputStream output;

        WebSocketFrame frame(byte[] packet) {
            return new WebSocketFrame(WebSocketFrame.OpCode.Binary,true,packet) {
                @Override public void write(OutputStream out) throws IOException {
                    if (output == null) output = new BufferedOutputStream(out,32768);
                    super.write(output);
                }
            };
        }
    }

    private final class Link extends WebSocket {
        final MediaWriter media = new MediaWriter();
        final Capture capture = new Capture(context);

        Link(IHTTPSession request) { super(request); }

        @Override protected void onOpen() {
            IHTTPSession request = getHandshakeRequest();
            if (!authorized(request)) { finish("locked"); return; }
            Map<String,String> params = request.getParms();
            ScheduledFuture<?> deadline = null;
            try {
                List<String> args = Capture.options(params);
                if ("1".equals(params.get("retry"))) {
                    if (!owner.compareAndSet(null,this)) { finish("busy"); return; }
                } else {
                    Link previous = owner.getAndSet(this);
                    if (previous != null) new Thread(() -> previous.finish("replaced")).start();
                }
                if (stopped || owner.get() != this) { finish("replaced"); return; }
                deadline = timer.schedule(() -> finish("timeout"),15,TimeUnit.SECONDS);
                capture.open(args,packet -> sendFrame(media.frame(packet)),() -> finish("lost"));
                if (owner.get() != this) return;
                send("ready");
                Host.log("已连接 " + request.getRemoteIpAddress());
            } catch (Exception e) {
                if (owner.get() == this) Host.log("串流启动失败 " + e,true);
                finish("failed");
            } finally {
                if (deadline != null) deadline.cancel(false);
            }
        }

        @Override protected void onMessage(WebSocketFrame frame) {
            if (owner.get() != this) return;
            try {
                if (frame.getOpCode() == WebSocketFrame.OpCode.Text) send("pong");
                else capture.input(frame.getBinaryPayload());
            } catch (IOException e) { finish("lost"); }
        }

        @Override protected void onException(IOException e) { finish("lost"); }
        @Override protected void onPong(WebSocketFrame frame) {}
        @Override protected void onClose(CloseCode code,String reason,boolean remote) { finish(null); }

        private void finish(String reason) {
            owner.compareAndSet(this,null);
            if (!capture.close()) return;
            if (reason != null && isOpen()) {
                try { close(CloseCode.NormalClosure,reason,false); } catch (IOException ignored) {}
            }
        }
    }
}
