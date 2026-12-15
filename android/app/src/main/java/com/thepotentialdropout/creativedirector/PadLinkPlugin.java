package com.thepotentialdropout.creativedirector;

import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A plain line-by-line connection to the Creative Director desktop app, used when this device is its drawing pad.
 * Everything sent through it is already encrypted by the web side (see src/pad.js), and it only connects to the
 * address the person typed or scanned.
 */
@CapacitorPlugin(name = "PadLink", permissions = { @Permission(alias = "network", strings = { "android.permission.ACCESS_LOCAL_NETWORK" }) })
public class PadLinkPlugin extends Plugin {
    private static final int MAX_LINE = 12_000_000;
    private final ExecutorService out = Executors.newSingleThreadExecutor();
    private volatile Socket socket;

    @PluginMethod
    public void connect(PluginCall call) {
        final String host = call.getString("host");
        final Integer port = call.getInt("port");
        if (host == null || port == null || port < 1 || port > 65535) { call.reject("Bad address"); return; }
        // Android 17 and newer ask before an app may talk to other devices on the same network
        if (Build.VERSION.SDK_INT >= 37 && getPermissionState("network") != PermissionState.GRANTED) { requestPermissionForAlias("network", call, "networkAnswer"); return; }
        open(call, host, port);
    }

    @PermissionCallback
    private void networkAnswer(PluginCall call) {
        if (getPermissionState("network") != PermissionState.GRANTED) { call.reject("Permission refused", "NETWORK_DENIED"); return; }
        open(call, call.getString("host"), call.getInt("port"));
    }

    private void open(PluginCall call, String host, int port) {
        shut(socket);
        new Thread(() -> {
            Socket s = new Socket();
            try {
                s.setTcpNoDelay(true);
                s.connect(new InetSocketAddress(host, port), 7000);
                socket = s;
                call.resolve();
                read(s);
            } catch (IOException e) {
                if (socket == s) done(s); else { shut(s); call.reject("Could not connect"); }
            }
        }, "pad-link").start();
    }

    private void read(Socket s) throws IOException {
        InputStream in = new BufferedInputStream(s.getInputStream(), 65536);
        ByteArrayOutputStream line = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) {
            int from = 0;
            for (int i = 0; i < n; i++) {
                if (buf[i] != '\n') continue;
                line.write(buf, from, i - from);
                from = i + 1;
                JSObject o = new JSObject();
                o.put("line", new String(line.toByteArray(), StandardCharsets.US_ASCII));
                line.reset();
                notifyListeners("line", o);
            }
            line.write(buf, from, n - from);
            if (line.size() > MAX_LINE) break;
        }
        done(s);
    }

    @PluginMethod
    public void write(PluginCall call) {
        final String line = call.getString("line");
        final Socket s = socket;
        if (line == null || s == null) { call.reject("Not connected"); return; }
        out.execute(() -> {
            try {
                s.getOutputStream().write((line + "\n").getBytes(StandardCharsets.US_ASCII));
                call.resolve();
            } catch (IOException e) { call.reject("Disconnected"); shut(s); }
        });
    }

    @PluginMethod
    public void close(PluginCall call) { shut(socket); call.resolve(); }

    private void done(Socket s) {
        shut(s);
        if (socket == s) { socket = null; notifyListeners("closed", new JSObject()); }
    }

    private static void shut(Socket s) { if (s != null) try { s.close(); } catch (IOException ignored) { /* already closed */ } }

    @Override
    protected void handleOnDestroy() { shut(socket); out.shutdown(); }
}
