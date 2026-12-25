package io.github.cedar17.webscrcpy;

import android.app.*;
import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
import android.text.InputType;
import android.text.InputFilter;
import android.text.TextUtils;
import java.util.concurrent.TimeUnit;
import android.widget.*;
import java.net.*;
import java.util.*;

public final class Home extends Activity {
    private TextView root, state, logs, address;
    private EditText pin;
    private Button action;
    private int[] colors;
    private Boolean granted = false;

    static int[] palette(Context c) {
        if (Build.VERSION.SDK_INT < 31)
            return new int[]{0xff111617,0xff202829,0xffa6f1db,0xffedf6f6,0xff15403c};
        return new int[]{c.getColor(android.R.color.system_neutral1_900),
            c.getColor(android.R.color.system_neutral1_800), c.getColor(android.R.color.system_accent1_200),
            c.getColor(android.R.color.system_neutral1_50), c.getColor(android.R.color.system_accent1_800)};
    }

    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    private LinearLayout section(LinearLayout parent) {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(dp(18),dp(12),dp(18),dp(12));
        if (parent != null) card(parent,layout,colors[1],22,-2);
        return layout;
    }

    private void card(LinearLayout parent, android.view.View view, int color, int radius, int height) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(radius));
        view.setBackground(bg);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1,height);
        params.topMargin = dp(12);
        parent.addView(view,params);
    }

    private TextView label(LinearLayout group, String value, int size) {
        TextView v = new TextView(this);
        v.setTextSize(size);
        v.setTextColor(size >= 18 ? colors[2] : colors[3]);
        v.setText(value);
        v.setPadding(0,dp(4),0,dp(4));
        group.addView(v,-1,-2);
        return v;
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        colors = palette(this);
        getWindow().setStatusBarColor(colors[0]);
        getWindow().setNavigationBarColor(colors[0]);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(colors[0]);
        LinearLayout page = section(null);
        scroll.addView(page);
        setContentView(scroll);
        label(page,"WebScrcpy",30);
        label(page,"通过浏览器投屏并控制本机",15);
        LinearLayout status = section(page);
        root = label(status,"Root 权限：检查中",16);
        state = label(status,"",16);
        label(status,"访问地址（点击复制）",14);
        address = label(status,"",19);
        address.setOnClickListener(v -> {
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("WebScrcpy",address.getText()));
            if (Build.VERSION.SDK_INT < 33) Toast.makeText(this,"已复制",Toast.LENGTH_SHORT).show();
        });

        SharedPreferences prefs = Host.prefs(this);
        LinearLayout options = section(page);
        label(options,"PIN（可选）",16);
        pin = new EditText(this) {
            @Override protected void onTextChanged(CharSequence text, int start, int before, int count) {
                super.onTextChanged(text,start,before,count);
                if (this == pin) prefs.edit().putString("pin",text.toString()).apply();
            }
        };
        pin.setText(prefs.getString("pin",""));
        pin.setInputType(InputType.TYPE_CLASS_NUMBER);
        pin.setFilters(new InputFilter[]{new InputFilter.LengthFilter(6)});
        pin.setHint("留空允许直接访问，或输入 6 位数字");
        pin.setTextSize(16);
        pin.setBackgroundTintList(ColorStateList.valueOf(colors[2]));
        options.addView(pin,-1,-2);
        Switch boot = new Switch(this);
        boot.setText("开机自动启动");
        boot.setMinHeight(dp(48));
        boot.setChecked(prefs.getBoolean("auto_start",false));
        boot.setOnCheckedChangeListener((v,b) -> prefs.edit().putBoolean("auto_start",b).apply());
        options.addView(boot,-1,-2);
        action = new Button(this);
        action.setAllCaps(false);
        action.setTextColor(colors[4]);
        card(page,action,colors[2],26,dp(52));
        action.setOnClickListener(v -> {
            Intent host = new Intent(this,Host.class);
            if (Host.running) { stopService(host); return; }
            if (Boolean.FALSE.equals(granted)) { checkRoot(); return; }
            if (!pin.getText().toString().matches(Host.PIN)) { pin.setError("请输入 6 位数字或留空"); return; }
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0)
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},1);
            startForegroundService(host);
        });
        LinearLayout history = section(page);
        TextView clear = label(history,"运行日志  ·  点击清空",16);
        clear.setOnClickListener(v -> { Host.history.clear(); render(); });
        logs = label(history,"",13);
        logs.setTextIsSelectable(true);
    }

    @Override protected void onStart() {
        super.onStart();
        Host.change = this::render;
        String ip = localAddress();
        address.setEnabled(ip != null);
        address.setText("http://" + (ip == null ? "<手机 IP>" : ip) + ":" + Host.PORT);
        if (Boolean.FALSE.equals(granted)) checkRoot(); else render();
    }

    private void checkRoot() {
        granted = null;
        render();
        new Thread(() -> {
            boolean ok = false;
            try {
                java.lang.Process p = new ProcessBuilder("su","-c","test $(id -u) = 0").start();
                if (p.waitFor(30,TimeUnit.SECONDS)) ok = p.exitValue() == 0;
                else p.destroy();
            } catch (Exception e) { Host.log(e.toString()); }
            boolean result = ok;
            runOnUiThread(() -> { granted = result; render(); });
        }).start();
    }

    @Override protected void onStop() { Host.change = null; super.onStop(); }

    private void render() {
        root.setText("Root 权限：" + (granted == null ? "检查中" : granted ? "已授权" : "未授权"));
        state.setText("服务状态：" + (Host.running ? "运行中" : "已停止"));
        pin.setEnabled(!Host.running);
        action.setEnabled(granted != null || Host.running);
        action.setAlpha(action.isEnabled() ? 1f : .55f);
        action.setText(Host.running ? "停止 WebScrcpy" : Boolean.FALSE.equals(granted) ? "重新授权" : "启动 WebScrcpy");
        logs.setText(Host.history.isEmpty() ? "暂无输出" : TextUtils.join("\n",Host.history));
    }

    static String localAddress() {
        String url = null;
        try {
            for (NetworkInterface nic : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!nic.isUp() || nic.isLoopback()) continue;
                for (InetAddress a : Collections.list(nic.getInetAddresses())) {
                    if (!(a instanceof Inet4Address)) continue;
                    String value = a.getHostAddress();
                    if (nic.getName().startsWith("wlan")) return value;
                    if (url == null || nic.getName().startsWith("eth")) url = value;
                }
            }
        } catch (SocketException e) { Host.log(e.toString()); }
        return url;
    }
}
