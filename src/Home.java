package io.github.cedar17.webscrcpy;

import android.app.*;
import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.drawable.*;
import android.net.Uri;
import android.view.*;
import static android.view.ViewGroup.LayoutParams.*;
import android.os.*;
import android.text.InputType;
import android.text.InputFilter;
import android.text.TextUtils;
import java.util.concurrent.TimeUnit;
import android.widget.*;
import java.net.*;
import java.util.*;

public final class Home extends Activity {
    private TextView root, state, logs, address, details, clear;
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

    private GradientDrawable shape(int color, int radius) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(radius));
        return bg;
    }

    private LinearLayout section(LinearLayout parent) {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(dp(20),dp(12),dp(20),dp(12));
        if (parent != null) {
            column.setBackground(shape(colors[1],22));
            add(parent,column);
        }
        return column;
    }

    private void add(LinearLayout parent, View view) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(MATCH_PARENT,WRAP_CONTENT);
        params.topMargin = dp(14);
        parent.addView(view,params);
    }

    private TextView label(LinearLayout group, String value, int size) {
        TextView text = new TextView(this);
        text.setTextSize(size);
        text.setTextColor(colors[3]);
        text.setText(value);
        text.setGravity(Gravity.CENTER_VERTICAL);
        text.setPadding(0,dp(6),0,dp(6));
        if (size < 15) text.setAlpha(.72f);
        group.addView(text,MATCH_PARENT,WRAP_CONTENT);
        return text;
    }

    private void feedback(View view) {
        view.setFocusable(true);
        view.setForeground(new RippleDrawable(ColorStateList.valueOf((colors[2] & 0xffffff) | 0x30000000),
            null,shape(0xffffffff,16)));
    }

    private ColorStateList checked(int on, int off) {
        return new ColorStateList(new int[][]{{android.R.attr.state_checked},{}},new int[]{on,off});
    }

    private void status(TextView row, String text, boolean active) {
        GradientDrawable dot = shape(active ? colors[2] : colors[3],5);
        dot.setSize(dp(8),dp(8));
        if (!active) dot.setAlpha(95);
        row.setCompoundDrawablesRelativeWithIntrinsicBounds(dot,null,null,null);
        row.setCompoundDrawablePadding(dp(12));
        row.setText(text);
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        colors = palette(this);
        getWindow().setStatusBarColor(colors[0]);
        getWindow().setNavigationBarColor(colors[0]);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(colors[0]);
        LinearLayout page = section(null);
        int inset = dp(Math.max(0,(getResources().getConfiguration().screenWidthDp - 520) / 2));
        scroll.setPadding(inset,0,inset,0);
        scroll.setFillViewport(true);
        scroll.addView(page);
        setContentView(scroll);
        TextView title = label(page,"WebScrcpy",27);
        Drawable mark = getDrawable(R.drawable.mark).mutate();
        mark.setTint(colors[2]);
        title.setCompoundDrawablesRelativeWithIntrinsicBounds(mark,null,null,null);
        title.setCompoundDrawablePadding(dp(10));
        title.setMinHeight(dp(68));
        LinearLayout status = section(page);
        root = label(status,"",16);
        state = label(status,"",16);
        TextView hint = label(status,"访问地址 · 点击复制",13);
        hint.setPadding(0,dp(16),0,0);
        address = label(status,"",18);
        address.setMinHeight(dp(48));
        address.setSingleLine();
        address.setAutoSizeTextTypeUniformWithConfiguration(12,18,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        address.setTextColor(colors[2]);
        feedback(address);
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
        pin.setHint("6 位数字，留空可直接访问");
        pin.setTextColor(colors[3]);
        pin.setSingleLine();
        pin.setMinHeight(dp(48));
        pin.setTextSize(16);
        pin.setBackgroundTintList(ColorStateList.valueOf(colors[2]));
        options.addView(pin,-1,-2);
        Switch boot = new Switch(this);
        boot.setText("开机自动启动");
        boot.setMinHeight(dp(52));
        boot.setTextColor(colors[3]);
        boot.setTextSize(16);
        boot.setThumbTintList(checked(colors[4],colors[3]));
        boot.setTrackTintList(checked(colors[2],colors[0]));
        boot.setChecked(prefs.getBoolean("auto_start",false));
        boot.setOnCheckedChangeListener((v,b) -> prefs.edit().putBoolean("auto_start",b).apply());
        options.addView(boot,-1,-2);
        action = new Button(this);
        action.setAllCaps(false);
        action.setTextColor(colors[4]);
        action.setMinHeight(dp(54));
        action.setTextSize(17);
        action.setBackground(new RippleDrawable(ColorStateList.valueOf(0x24000000),shape(colors[2],32),shape(0xffffffff,32)));
        add(page,action);
        action.setOnClickListener(v -> {
            Intent host = new Intent(this,Host.class);
            if (Host.running) { stopService(host); return; }
            if (Boolean.FALSE.equals(granted)) { checkRoot(); return; }
            if (!pin.getText().toString().matches(Host.PIN)) { pin.setError("请输入 6 位数字或留空"); return; }
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0)
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},1);
            startForegroundService(host);
        });
        details = label(page,"",15);
        details.setGravity(Gravity.CENTER);
        details.setMinHeight(dp(56));
        feedback(details);
        details.setOnClickListener(v -> { Host.showLogs = !Host.showLogs; render(); });
        logs = label(page,"",13);
        logs.setTextIsSelectable(true);
        clear = label(page,"清空日志",14);
        clear.setMinHeight(dp(48));
        clear.setGravity(Gravity.CENTER);
        clear.setTextColor(colors[2]);
        feedback(clear);
        clear.setOnClickListener(v -> { Host.history.clear(); render(); });

        page.addView(new Space(this),new LinearLayout.LayoutParams(0,0,1));
        TextView footer = label(page,getString(R.string.version) + "  ·  GitHub ↗",13);
        footer.setMinHeight(dp(48));
        footer.setGravity(Gravity.CENTER);
        feedback(footer);
        footer.setOnClickListener(v -> {
            Uri repo = Uri.parse("https://github.com/Cedar17/WebScrcpy");
            try { startActivity(new Intent(Intent.ACTION_VIEW,repo)); }
            catch (ActivityNotFoundException e) { Toast.makeText(this,"没有可用的浏览器",Toast.LENGTH_SHORT).show(); }
        });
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
        status(root,"Root 权限    " + (granted == null ? "检查中" : granted ? "已授权" : "未授权"),Boolean.TRUE.equals(granted));
        status(state,"服务状态    " + (Host.running ? "运行中" : "已停止"),Host.running);
        pin.setEnabled(!Host.running);
        action.setEnabled(granted != null || Host.running);
        action.setAlpha(action.isEnabled() ? 1f : .55f);
        action.setText(Host.running ? "停止服务" : Boolean.FALSE.equals(granted) ? "重新授权" : "启动服务");
        details.setText(Host.showLogs ? "收起日志  ▴" : "运行日志  ▾");
        logs.setVisibility(Host.showLogs ? View.VISIBLE : View.GONE);
        clear.setVisibility(Host.showLogs && !Host.history.isEmpty() ? View.VISIBLE : View.GONE);
        if (Host.showLogs) logs.setText(Host.history.isEmpty() ? "暂无输出" : TextUtils.join("\n",Host.history));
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
