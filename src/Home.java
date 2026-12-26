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
    private TextView root, state, logs, address, hint, details, clear;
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

    private ColorStateList checked(int on, int off) {
        return new ColorStateList(new int[][]{{android.R.attr.state_checked},{}},new int[]{on,off});
    }

    private void status(TextView row, int text, boolean active) {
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
        hint = label(status,"",13);
        hint.setPadding(0,dp(16),0,0);
        address = label(status,"",18);
        address.setMinHeight(dp(48));
        address.setMaxLines(1);
        address.setAutoSizeTextTypeUniformWithConfiguration(12,18,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        address.setTextColor(colors[2]);
        address.setOnClickListener(v -> {
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("WebScrcpy",address.getText()));
            if (Build.VERSION.SDK_INT < 33) Toast.makeText(this,R.string.copied,Toast.LENGTH_SHORT).show();
        });

        SharedPreferences prefs = Host.prefs(this);
        LinearLayout options = section(page);
        label(options,getString(R.string.pin_label),16);
        pin = new EditText(this) {
            @Override protected void onTextChanged(CharSequence text, int start, int before, int count) {
                super.onTextChanged(text,start,before,count);
                if (this == pin) prefs.edit().putString("pin",text.toString()).apply();
            }
        };
        pin.setText(prefs.getString("pin",""));
        pin.setInputType(InputType.TYPE_CLASS_NUMBER);
        pin.setFilters(new InputFilter[]{new InputFilter.LengthFilter(6)});
        pin.setHint(R.string.pin_hint);
        pin.setTextColor(colors[3]);
        pin.setSingleLine();
        pin.setMinHeight(dp(48));
        pin.setTextSize(16);
        pin.setBackgroundTintList(ColorStateList.valueOf(colors[2]));
        options.addView(pin,-1,-2);
        Switch boot = new Switch(this);
        boot.setText(R.string.boot);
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
        action.setBackground(new RippleDrawable(ColorStateList.valueOf(0x24000000),shape(colors[2],32),null));
        add(page,action);
        action.setOnClickListener(v -> {
            Intent host = new Intent(this,Host.class);
            if (Host.running) { stopService(host); return; }
            if (Boolean.FALSE.equals(granted)) { checkRoot(); return; }
            if (!pin.getText().toString().matches(Host.PIN)) {
                pin.requestFocus();
                pin.setError(getString(R.string.invalid_pin));
                return;
            }
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0)
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},1);
            startForegroundService(host);
        });
        details = label(page,"",15);
        details.setGravity(Gravity.CENTER);
        details.setMinHeight(dp(56));
        details.setOnClickListener(v -> { Host.showLogs = !Host.showLogs; render(); });
        logs = label(page,"",13);
        logs.setTextIsSelectable(true);
        clear = label(page,getString(R.string.clear_logs),14);
        clear.setMinHeight(dp(48));
        clear.setGravity(Gravity.CENTER);
        clear.setTextColor(colors[2]);
        clear.setOnClickListener(v -> { Host.history.clear(); render(); });

        page.addView(new Space(this),new LinearLayout.LayoutParams(0,0,1));
        TextView footer = label(page,getString(R.string.version) + "  ·  GitHub ↗",13);
        footer.setMinHeight(dp(48));
        footer.setGravity(Gravity.CENTER);
        footer.setOnClickListener(v -> {
            Uri repo = Uri.parse("https://github.com/Cedar17/WebScrcpy");
            try { startActivity(new Intent(Intent.ACTION_VIEW,repo)); }
            catch (ActivityNotFoundException e) { Toast.makeText(this,R.string.no_browser,Toast.LENGTH_SHORT).show(); }
        });
    }

    @Override protected void onStart() {
        super.onStart();
        Host.change = this::render;
        String ip = localAddress();
        address.setEnabled(ip != null);
        hint.setText(ip == null ? R.string.address : R.string.copy_address);
        address.setText(ip == null ? getString(R.string.no_ip) : "http://" + ip + ":" + Host.PORT);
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
        status(root,granted == null ? R.string.checking : granted ? R.string.granted : R.string.denied,Boolean.TRUE.equals(granted));
        status(state,Host.running ? R.string.running : R.string.stopped,Host.running);
        pin.setEnabled(!Host.running);
        action.setEnabled(granted != null || Host.running);
        action.setAlpha(action.isEnabled() ? 1f : .55f);
        action.setText(Host.running ? R.string.stop : Boolean.FALSE.equals(granted) ? R.string.retry : R.string.start);
        details.setText(Host.showLogs ? R.string.hide_logs : R.string.show_logs);
        logs.setVisibility(Host.showLogs ? View.VISIBLE : View.GONE);
        clear.setVisibility(Host.showLogs && !Host.history.isEmpty() ? View.VISIBLE : View.GONE);
        if (Host.showLogs) logs.setText(Host.history.isEmpty() ? getString(R.string.empty_logs) : TextUtils.join("\n",Host.history));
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
