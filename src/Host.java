package io.github.cedar17.webscrcpy;

import android.app.*;
import android.content.*;
import android.os.*;
import java.util.ArrayDeque;

public final class Host extends Service {
    static boolean running;
    static Runnable change;
    static final ArrayDeque<String> history = new ArrayDeque<>();
    private Gateway gateway;

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("webscrcpy",MODE_PRIVATE);
    }

    static void log(String message) {
        new Handler(Looper.getMainLooper()).post(() -> {
            if (history.size() == 60) history.removeLast();
            history.addFirst(message);
            if (change != null) change.run();
        });
    }

    public static final class Boot extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent intent) {
            if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()) && prefs(c).getBoolean("auto_start",false))
                c.startForegroundService(new Intent(c,Host.class));
        }
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if (running) return START_STICKY;
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel("host","WebScrcpy",NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this,0,new Intent(this,Home.class),PendingIntent.FLAG_IMMUTABLE);
        startForeground(1,new Notification.Builder(this,"host").setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle("WebScrcpy").setContentText("服务运行中 · TCP 8079")
            .setContentIntent(open).setOngoing(true).build());
        try {
            gateway = new Gateway(this,prefs(this).getString("pin",""));
            gateway.start(35000);
            running = true;
            log("已监听 TCP 8079");
            return START_STICKY;
        } catch (Exception e) {
            log("启动失败 " + e);
            stopSelf();
            return START_NOT_STICKY;
        }
    }

    @Override public void onDestroy() {
        if (gateway != null) gateway.shutdown();
        running = false;
        log("服务已停止");
        super.onDestroy();
    }
}
