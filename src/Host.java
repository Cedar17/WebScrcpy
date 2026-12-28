package io.github.cedar17.webscrcpy;

import android.app.*;
import android.content.*;
import android.os.*;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.Locale;

public final class Host extends Service {
    static final int PORT = 8079;
    static final String PIN = "([0-9]{6})?";
    private static final Handler main = new Handler(Looper.getMainLooper());
    static boolean running, showLogs;
    static Runnable change;
    static final ArrayDeque<String> history = new ArrayDeque<>();
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm:ss.SSS",Locale.ROOT);
    private static String previous, firstTime;
    private static int repeats;
    private Gateway gateway;
    private PendingIntent open;

    private void showNotification() {
        startForeground(1,new Notification.Builder(this,"host").setSmallIcon(R.drawable.mark)
            .setContentTitle("WebScrcpy").setContentText(getString(R.string.notification,PORT))
            .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).build());
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration config) {
        super.onConfigurationChanged(config);
        if (running) showNotification();
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("webscrcpy",MODE_PRIVATE);
    }

    static void log(String message) { log(message,false); }

    static void log(String message, boolean expand) {
        String time = LocalTime.now().format(CLOCK);
        main.post(() -> {
            if (expand) showLogs = true;
            if (!history.isEmpty() && message.equals(previous)) {
                history.removeFirst();
                repeats++;
            } else {
                if (history.size() == 60) history.removeLast();
                previous = message;
                firstTime = time;
                repeats = 1;
            }
            String prefix = (repeats == 1 ? time : firstTime + "–" + time + " ×" + repeats) + " ";
            history.addFirst(prefix + message.replace("\n","\n" + prefix));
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
        open = PendingIntent.getActivity(this,0,new Intent(this,Home.class),PendingIntent.FLAG_IMMUTABLE);
        showNotification();
        try {
            String pin = prefs(this).getString("pin","");
            if (!pin.matches(PIN)) throw new IllegalArgumentException("PIN 未填完整");
            gateway = new Gateway(this,pin);
            gateway.start(35000);
            running = true;
            log("已监听 TCP " + PORT);
            return START_STICKY;
        } catch (Exception e) {
            log("启动失败 " + e,true);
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
