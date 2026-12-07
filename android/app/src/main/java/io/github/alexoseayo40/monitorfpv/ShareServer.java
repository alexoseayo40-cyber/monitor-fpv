package io.github.alexoseayo40.monitorfpv;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Lets other phones on the same wifi (or on this phone's hotspot) watch the picture in their browser.
 * Serves a small viewer page and an MJPEG stream (multipart/x-mixed-replace, which any browser shows
 * in an <img>). A short random key in the URL keeps out anyone who hasn't scanned the QR.
 */
class ShareServer {
    interface Listener {
        void onViewers(int count);
    }

    static final int MAX_VIEWERS = 6;
    private static final String BOUNDARY = "monitorfpvframe";

    private final Object lock = new Object();
    private final AtomicInteger viewers = new AtomicInteger();
    private final Listener listener;
    private byte[] frame;
    private long seq;
    private ServerSocket server;
    private volatile boolean running;
    private String key;

    ShareServer(Listener listener) {
        this.listener = listener;
    }

    synchronized boolean isRunning() {
        return server != null;
    }

    synchronized String key() {
        return key;
    }

    /** Starts on port 8080 (easy to type), or any free port if that one is taken. */
    synchronized int start() throws IOException {
        if (server != null) return server.getLocalPort();
        key = newKey();
        ServerSocket s = new ServerSocket();
        s.setReuseAddress(true);
        try {
            s.bind(new InetSocketAddress(8080), 8);
        } catch (IOException e) {
            s.close();
            s = new ServerSocket(0, 8);
        }
        server = s;
        running = true;
        Thread t = new Thread(this::acceptLoop, "share-server");
        t.setDaemon(true);
        t.start();
        return s.getLocalPort();
    }

    synchronized void stop() {
        running = false;
        try {
            if (server != null) server.close();
        } catch (IOException ignored) {
        }
        server = null;
        synchronized (lock) {
            frame = null;
            lock.notifyAll();
        }
    }

    void publish(byte[] jpeg) {
        if (!running) return;
        synchronized (lock) {
            frame = jpeg;
            seq++;
            lock.notifyAll();
        }
    }

    /** IPv4 addresses of this phone on wifi or hotspot (not mobile data, not loopback). */
    static List<String> addresses() {
        List<String> out = new ArrayList<>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                String name = ni.getName();
                if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("dummy")) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) out.add(a.getHostAddress());
                }
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private static String newKey() {
        String abc = "abcdefghjkmnpqrstuvwxyz23456789";
        SecureRandom r = new SecureRandom();
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 6; i++) sb.append(abc.charAt(r.nextInt(abc.length())));
        return sb.toString();
    }

    private void acceptLoop() {
        ServerSocket s;
        synchronized (this) {
            s = server;
        }
        while (running && s != null && !s.isClosed()) {
            try {
                Socket c = s.accept();
                Thread t = new Thread(() -> serve(c), "share-client");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                if (!running) return;
            }
        }
    }

    private static void send(OutputStream out, String status, String type, byte[] body) throws IOException {
        out.write(("HTTP/1.1 " + status + "\r\n"
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Cache-Control: no-store\r\n"
                + "Connection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.write(body);
        out.flush();
    }

    private void serve(Socket c) {
        try (Socket sock = c) {
            sock.setTcpNoDelay(true);
            sock.setSoTimeout(15000);
            BufferedReader in = new BufferedReader(new InputStreamReader(sock.getInputStream(), StandardCharsets.US_ASCII));
            String request = in.readLine();
            String line;
            while ((line = in.readLine()) != null && !line.isEmpty()) {
                // skip headers
            }
            sock.setSoTimeout(0);
            OutputStream out = sock.getOutputStream();
            String k = key();
            if (request == null || !request.startsWith("GET ") || k == null) return;
            String path = request.split(" ")[1];
            boolean authorised = path.contains("k=" + k);
            if (path.startsWith("/stream")) {
                if (!authorised) {
                    send(out, "403 Forbidden", "text/plain", new byte[0]);
                    return;
                }
                stream(out);
            } else if (path.equals("/") || path.startsWith("/?")) {
                if (!authorised) {
                    send(out, "403 Forbidden", "text/html; charset=utf-8",
                            page("Escanea otra vez el código QR de la app Monitor FPV.", null).getBytes(StandardCharsets.UTF_8));
                    return;
                }
                send(out, "200 OK", "text/html; charset=utf-8", page(null, k).getBytes(StandardCharsets.UTF_8));
            } else {
                send(out, "404 Not Found", "text/plain", new byte[0]);
            }
        } catch (IOException | InterruptedException ignored) {
            // viewer went away
        }
    }

    private void stream(OutputStream out) throws IOException, InterruptedException {
        if (viewers.get() >= MAX_VIEWERS) {
            send(out, "503 Service Unavailable", "text/plain", "Demasiados espectadores".getBytes(StandardCharsets.UTF_8));
            return;
        }
        listener.onViewers(viewers.incrementAndGet());
        try {
            out.write(("HTTP/1.1 200 OK\r\n"
                    + "Content-Type: multipart/x-mixed-replace; boundary=" + BOUNDARY + "\r\n"
                    + "Cache-Control: no-store\r\n"
                    + "Connection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            long sent = -1;
            while (running) {
                byte[] f;
                synchronized (lock) {
                    while (running && (frame == null || seq == sent)) lock.wait(1000);
                    if (!running) return;
                    f = frame;
                    sent = seq;
                }
                out.write(("--" + BOUNDARY + "\r\nContent-Type: image/jpeg\r\nContent-Length: " + f.length + "\r\n\r\n")
                        .getBytes(StandardCharsets.US_ASCII));
                out.write(f);
                out.write("\r\n".getBytes(StandardCharsets.US_ASCII));
                out.flush();
            }
        } finally {
            listener.onViewers(viewers.decrementAndGet());
        }
    }

    private static String page(String error, String key) {
        String body = error != null
                ? "<p class=\"msg\">" + error + "</p>"
                : "<img id=\"v\" src=\"/stream?k=" + key + "\" alt=\"Vídeo FPV\">"
                + "<p class=\"msg\" id=\"m\" hidden>Se ha cortado la conexión. Reintentando…</p>"
                + "<script>"
                + "var v=document.getElementById('v'),m=document.getElementById('m');"
                + "v.onerror=function(){m.hidden=false;setTimeout(function(){v.src='/stream?k=" + key + "&r='+Date.now();},2000);};"
                + "v.onload=function(){m.hidden=true;};"
                + "document.body.onclick=function(){var e=document.documentElement;"
                + "(e.requestFullscreen||e.webkitRequestFullscreen||function(){}).call(e);};"
                + "</script>";
        return "<!doctype html><html lang=\"es\"><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\">"
                + "<meta name=\"theme-color\" content=\"#000\"><title>Monitor FPV · En directo</title>"
                + "<style>html,body{margin:0;height:100%;background:#000;color:#e8eaed;font:15px system-ui,sans-serif}"
                + "body{display:flex;align-items:center;justify-content:center}"
                + "img{width:100%;height:100%;object-fit:contain}"
                + ".msg{position:fixed;left:0;right:0;bottom:16px;text-align:center;padding:0 16px}"
                + "</style></head><body>" + body + "</body></html>";
    }
}
