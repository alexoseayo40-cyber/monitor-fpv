package io.github.alexoseayo40.monitorfpv;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

/**
 * Tiny HTTP server on 127.0.0.1 that streams the latest JPEG frame to the web view.
 * Each frame is sent as a 4-byte big-endian length followed by the JPEG bytes.
 * A random token in the URL keeps other apps on the phone out.
 */
class FrameServer {
    private final Object lock = new Object();
    private byte[] frame;
    private long seq;
    private ServerSocket server;
    private volatile boolean running;
    final String token;

    FrameServer() {
        byte[] b = new byte[16];
        new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format("%02x", x));
        token = sb.toString();
    }

    synchronized int start() throws IOException {
        if (server != null) return server.getLocalPort();
        server = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"));
        running = true;
        Thread t = new Thread(this::acceptLoop, "uvc-frame-server");
        t.setDaemon(true);
        t.start();
        return server.getLocalPort();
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
        synchronized (lock) {
            frame = jpeg;
            seq++;
            lock.notifyAll();
        }
    }

    private void acceptLoop() {
        ServerSocket s = server;
        while (running && s != null && !s.isClosed()) {
            try {
                Socket c = s.accept();
                Thread t = new Thread(() -> serve(c), "uvc-frame-client");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                if (!running) return;
            }
        }
    }

    private void serve(Socket c) {
        try (Socket sock = c) {
            sock.setTcpNoDelay(true);
            BufferedReader in = new BufferedReader(new InputStreamReader(sock.getInputStream(), StandardCharsets.US_ASCII));
            String request = in.readLine();
            String line;
            while ((line = in.readLine()) != null && !line.isEmpty()) {
                // skip headers
            }
            OutputStream out = sock.getOutputStream();
            if (request == null || !request.startsWith("GET ") || !request.contains("t=" + token)) {
                out.write(("HTTP/1.1 403 Forbidden\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                return;
            }
            out.write(("HTTP/1.1 200 OK\r\n"
                    + "Content-Type: application/octet-stream\r\n"
                    + "Access-Control-Allow-Origin: *\r\n"
                    + "Cache-Control: no-store\r\n"
                    + "Connection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            out.flush();
            long sent = -1;
            byte[] header = new byte[4];
            while (running) {
                byte[] f;
                synchronized (lock) {
                    while (running && (frame == null || seq == sent)) lock.wait(1000);
                    if (!running) return;
                    f = frame;
                    sent = seq;
                }
                int n = f.length;
                header[0] = (byte) (n >>> 24);
                header[1] = (byte) (n >>> 16);
                header[2] = (byte) (n >>> 8);
                header[3] = (byte) n;
                out.write(header);
                out.write(f);
                out.flush();
            }
        } catch (IOException | InterruptedException ignored) {
            // client went away
        }
    }
}
