package io.github.cedar17.webscrcpy;

import fi.iki.elonen.NanoWSD.WebSocketFrame;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.*;

public class Protocol {
    private static DataInputStream stream(ByteBuffer data) {
        return new DataInputStream(new ByteArrayInputStream(data.array(),0,data.position()));
    }

    private static final class Writes extends ByteArrayOutputStream {
        int calls;
        @Override public void write(int value) { calls++; super.write(value); }
        @Override public void write(byte[] data, int offset, int length) {
            calls++;
            super.write(data,offset,length);
        }
    }

    private static void checkFrames() throws IOException {
        Writes plain = new Writes(), batched = new Writes();
        Gateway.MediaWriter writer = new Gateway.MediaWriter();
        Random random = new Random(17);
        for (int size : new int[]{0,9,125,126,200,8192,16384,32768,65535,65536,262144}) {
            byte[] data = new byte[size];
            random.nextBytes(data);
            new WebSocketFrame(WebSocketFrame.OpCode.Binary,true,data).write(plain);
            writer.frame(data).write(batched);
            assert Arrays.equals(plain.toByteArray(),batched.toByteArray());
            System.out.println("Frame bytes " + size + " writes " + plain.calls + " -> " + batched.calls);
            assert batched.calls <= (size < 32768 ? 1 : 2);
            plain.reset();
            batched.reset();
            plain.calls = batched.calls = 0;
        }
    }

    private static void loopback() throws Exception {
        try (java.net.ServerSocket server = new java.net.ServerSocket(0,1,java.net.InetAddress.getLoopbackAddress());
             java.net.Socket tx = new java.net.Socket(server.getInetAddress(),server.getLocalPort());
             java.net.Socket rx = server.accept()) {
            tx.setTcpNoDelay(true);
            OutputStream out = tx.getOutputStream();
            byte[] frame = new byte[8192];
            new Random(42).nextBytes(frame);
            ByteArrayOutputStream ref = new ByteArrayOutputStream();
            new WebSocketFrame(WebSocketFrame.OpCode.Binary,true,frame).write(ref);
            byte[] expected = ref.toByteArray();
            Gateway.MediaWriter writer = new Gateway.MediaWriter();
            java.util.concurrent.FutureTask<Void> reader = new java.util.concurrent.FutureTask<>(() -> {
                try (DataInputStream input = new DataInputStream(rx.getInputStream())) {
                byte[] packet = new byte[expected.length];
                for(int i=0;i<12000;i++){
                    input.readFully(packet);
                    assert Arrays.equals(packet,expected);
                }
                }
                return null;
            });
            new Thread(reader).start();
            for(int run=0;run<12;run++){
                boolean merged = (run%4==1 || run%4==2);
                long start = System.nanoTime();
                for(int i=0;i<1000;i++){
                    WebSocketFrame f = merged ? writer.frame(frame) : new WebSocketFrame(WebSocketFrame.OpCode.Binary,true,frame);
                    f.write(out);
                }
                System.out.println("loopback "+merged+" ns/frame "+((System.nanoTime()-start)/1000));
            }
            reader.get(10,java.util.concurrent.TimeUnit.SECONDS);
        }
    }

    public static void main(String[] args) throws Exception {
        checkFrames();
        loopback();
        Map<String,String> p = new HashMap<>();
        assert Capture.options(p).contains("video_bit_rate=4000000");
        assert Capture.options(p).contains("video_codec=h265");
        p.put("codec","h264");
        assert Capture.options(p).contains("video_codec=h264");
        p.put("new_display","");
        assert Capture.options(p).contains("new_display=");
        p.put("new_display","1080x1920/420");
        assert Capture.options(p).contains("new_display=1080x1920/420");
        for (String[] bad : new String[][]{{"video_encoder","bad input"},{"new_display","bad"},{"rate","0"}}) {
            p.clear();
            p.put(bad[0],bad[1]);
            try { Capture.options(p); throw new AssertionError(bad[0]); }
            catch (IllegalArgumentException expected) {}
        }
        assert Capture.valid(new byte[]{10,1});
        assert !Capture.valid(new byte[]{10,1,0});
        assert !Capture.valid(new byte[]{12,0,1,1,0,0,0,-1,0,0});
        assert Capture.valid(new byte[]{13,0,3,0,1,1});
        assert !Capture.valid(new byte[]{13,0,3,0,2,1});
        byte[] clip = ByteBuffer.allocate(15).put(0,(byte)9).putInt(10,1).array();
        assert Capture.valid(clip);
        assert !Capture.valid(Arrays.copyOf(clip,14));

        List<byte[]> out = new ArrayList<>();
        ByteBuffer video = ByteBuffer.allocate(80).putInt(0x68323634)
            .putInt(Integer.MIN_VALUE).putInt(1080).putInt(1920)
            .putLong(1L << 62).putInt(1).put((byte)7)
            .putLong((1L << 61) + 123456).putInt(1).put((byte)8);
        try { Capture.media(stream(video),1,out::add); }
        catch (EOFException expected) {}
        assert out.size() == 3;
        assert ByteBuffer.wrap(out.get(0)).getInt(1) == 1080;
        assert out.get(1)[1] == 64 && out.get(1)[9] == 7;
        assert out.get(2)[1] == 32 && ByteBuffer.wrap(out.get(2)).getInt(5) == 123456;
        Capture.media(stream(ByteBuffer.allocate(4).putInt(0)),2,out::add);
        assert out.get(3)[0] == 4;
        ByteBuffer device = ByteBuffer.allocate(30).put((byte)1).putLong(2)
            .put((byte)2).putShort((short)1).putShort((short)0)
            .put((byte)0).putInt(2).putShort((short)42);
        try { Capture.device(stream(device),out::add); }
        catch (EOFException expected) {}
        assert Arrays.equals(out.get(4),new byte[]{3,0,42});
        System.out.println("Protocol tests passed");
    }
}
