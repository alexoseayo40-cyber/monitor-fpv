package io.github.alexoseayo40.monitorfpv;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.herohan.uvcapp.CameraException;
import com.herohan.uvcapp.CameraHelper;
import com.herohan.uvcapp.ICameraHelper;
import com.serenegiant.usb.IFrameCallback;
import com.serenegiant.usb.Size;
import com.serenegiant.usb.UVCCamera;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;

/**
 * USB (UVC) capture cards for the web app. Android's browser engine can't see them, so this
 * reads the card with UVCAndroid (libuvc) and hands JPEG frames to the page over a local socket.
 * The page turns them back into a camera-like video stream.
 */
@CapacitorPlugin(
        name = "Uvc",
        permissions = {@Permission(strings = {Manifest.permission.CAMERA}, alias = "camera")}
)
public class UvcPlugin extends Plugin {
    private static final int USB_CLASS_VIDEO = 14;

    private ICameraHelper helper;
    private final FrameServer server = new FrameServer();
    private final ShareServer share = new ShareServer(count -> {
        JSObject ev = new JSObject();
        ev.put("count", count);
        notifyListeners("viewers", ev);
    });
    private UsbDevice current;
    private PluginCall pendingOpen;
    private int width;
    private int height;
    private byte[] nv21;
    private final ByteArrayOutputStream jpeg = new ByteArrayOutputStream(64 * 1024);

    @Override
    public void load() {
        helper = new CameraHelper();
        helper.setStateCallback(stateCallback);
    }

    @Override
    protected void handleOnDestroy() {
        if (helper != null) helper.release();
        helper = null;
        server.stop();
        share.stop();
    }

    // ---- devices ----

    private UsbManager usb() {
        return (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
    }

    private static boolean isVideo(UsbDevice d) {
        if (d.getDeviceClass() == USB_CLASS_VIDEO) return true;
        for (int i = 0; i < d.getInterfaceCount(); i++) {
            UsbInterface itf = d.getInterface(i);
            if (itf.getInterfaceClass() == USB_CLASS_VIDEO) return true;
        }
        return false;
    }

    private static String label(UsbDevice d) {
        String name = d.getProductName();
        if (name == null || name.trim().isEmpty()) {
            name = String.format("USB %04x:%04x", d.getVendorId(), d.getProductId());
        }
        return name.trim();
    }

    private UsbDevice find(String id) {
        for (UsbDevice d : usb().getDeviceList().values()) {
            if (d.getDeviceName().equals(id) && isVideo(d)) return d;
        }
        return null;
    }

    @PluginMethod
    public void list(PluginCall call) {
        JSArray arr = new JSArray();
        for (UsbDevice d : usb().getDeviceList().values()) {
            if (!isVideo(d)) continue;
            JSObject o = new JSObject();
            o.put("id", d.getDeviceName());
            o.put("label", label(d));
            o.put("vendorId", d.getVendorId());
            o.put("productId", d.getProductId());
            arr.put(o);
        }
        JSObject ret = new JSObject();
        ret.put("devices", arr);
        call.resolve(ret);
    }

    // ---- open / close ----

    @PluginMethod
    public void open(PluginCall call) {
        // Android only grants USB access to a camera device when the app holds the camera permission.
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermsCallback");
            return;
        }
        doOpen(call);
    }

    @PermissionCallback
    private void cameraPermsCallback(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) doOpen(call);
        else call.reject("Permiso de cámara denegado. Actívalo en los ajustes de la app.", "NotAllowedError");
    }

    private void doOpen(PluginCall call) {
        String id = call.getString("id");
        UsbDevice dev = id != null && !id.isEmpty() ? find(id) : null;
        if (dev == null) {
            for (UsbDevice d : usb().getDeviceList().values()) {
                if (isVideo(d)) {
                    dev = d;
                    break;
                }
            }
        }
        if (dev == null) {
            call.reject("No se encuentra ninguna capturadora. Conéctala y pulsa Buscar.", "NotFoundError");
            return;
        }
        if (pendingOpen != null) pendingOpen.reject("Cancelado", "AbortError");
        closeCurrent();
        pendingOpen = call;
        current = dev;
        try {
            server.start();
        } catch (Exception e) {
            pendingOpen = null;
            call.reject("No se pudo preparar el vídeo: " + e.getMessage());
            return;
        }
        // Asks for USB access if needed, then calls onDeviceOpen.
        helper.selectDevice(dev);
    }

    @PluginMethod
    public void close(PluginCall call) {
        closeCurrent();
        call.resolve();
    }

    private void closeCurrent() {
        if (current != null && helper != null) {
            helper.setFrameCallback(null, UVCCamera.PIXEL_FORMAT_NV21);
            helper.stopPreview();
            helper.closeCamera();
        }
        current = null;
    }

    private void failOpen(String message, String code) {
        if (pendingOpen != null) {
            pendingOpen.reject(message, code);
            pendingOpen = null;
        }
    }

    private final IFrameCallback frameCallback = new IFrameCallback() {
        @Override
        public void onFrame(ByteBuffer frame) {
            int w = width, h = height;
            int need = w * h * 3 / 2;
            if (w == 0 || frame.remaining() < need) return;
            if (nv21 == null || nv21.length != need) nv21 = new byte[need];
            frame.get(nv21, 0, need);
            jpeg.reset();
            new YuvImage(nv21, ImageFormat.NV21, w, h, null).compressToJpeg(new Rect(0, 0, w, h), 85, jpeg);
            byte[] out = jpeg.toByteArray();
            server.publish(out);
            share.publish(out);
        }
    };

    private final ICameraHelper.StateCallback stateCallback = new ICameraHelper.StateCallback() {
        @Override
        public void onAttach(UsbDevice device) {
            if (isVideo(device)) notifyListeners("devicechange", new JSObject());
        }

        @Override
        public void onDeviceOpen(UsbDevice device, boolean isFirstOpen) {
            if (current != null && device.getDeviceName().equals(current.getDeviceName())) {
                helper.openCamera();
            }
        }

        @Override
        public void onCameraOpen(UsbDevice device) {
            if (current == null || !device.getDeviceName().equals(current.getDeviceName())) return;
            Size size = helper.getPreviewSize();
            width = size != null ? size.width : 640;
            height = size != null ? size.height : 480;
            helper.setFrameCallback(frameCallback, UVCCamera.PIXEL_FORMAT_NV21);
            helper.startPreview();
            if (pendingOpen != null) {
                int port;
                try {
                    port = server.start();
                } catch (Exception e) {
                    failOpen("No se pudo preparar el vídeo: " + e.getMessage(), "AbortError");
                    return;
                }
                JSObject ret = new JSObject();
                ret.put("url", "http://127.0.0.1:" + port + "/stream?t=" + server.token);
                ret.put("width", width);
                ret.put("height", height);
                ret.put("id", device.getDeviceName());
                ret.put("label", label(device));
                pendingOpen.resolve(ret);
                pendingOpen = null;
            }
        }

        @Override
        public void onCameraClose(UsbDevice device) {
        }

        @Override
        public void onDeviceClose(UsbDevice device) {
        }

        @Override
        public void onDetach(UsbDevice device) {
            boolean wasCurrent = current != null && device.getDeviceName().equals(current.getDeviceName());
            if (wasCurrent) {
                current = null;
                failOpen("Capturadora desconectada.", "NotFoundError");
                notifyListeners("ended", new JSObject());
            }
            notifyListeners("devicechange", new JSObject());
        }

        @Override
        public void onCancel(UsbDevice device) {
            if (current != null && device.getDeviceName().equals(current.getDeviceName())) {
                current = null;
                failOpen("Permiso USB denegado. Vuelve a pulsar Conectar y acepta el aviso.", "NotAllowedError");
            }
        }

        @Override
        public void onError(UsbDevice device, CameraException e) {
            boolean busy = e.getCode() == CameraException.CAMERA_OPEN_ERROR_BUSY;
            failOpen(busy ? "La capturadora está ocupada. Desconéctala y vuelve a conectarla."
                    : "No se pudo abrir la capturadora. Desconéctala y vuelve a conectarla.", "NotReadableError");
        }
    };

    // ---- saving files (recordings, snapshots): the web view can't do downloads ----

    // ---- sharing with other phones on the same wifi / hotspot ----

    @PluginMethod
    public void shareStart(PluginCall call) {
        int port;
        try {
            port = share.start();
        } catch (IOException e) {
            call.reject("No se pudo abrir el servidor para compartir: " + e.getMessage(), "ShareError");
            return;
        }
        JSArray urls = new JSArray();
        for (String ip : ShareServer.addresses()) {
            urls.put("http://" + ip + (port == 80 ? "" : ":" + port) + "/?k=" + share.key());
        }
        JSObject ret = new JSObject();
        ret.put("urls", urls);
        ret.put("port", port);
        call.resolve(ret);
    }

    @PluginMethod
    public void shareStop(PluginCall call) {
        share.stop();
        call.resolve();
    }

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name", "monitor-fpv");
        String mime = call.getString("mime", "application/octet-stream");
        String data = call.getString("data");
        if (data == null) {
            call.reject("Sin datos");
            return;
        }
        byte[] bytes = Base64.decode(data, Base64.DEFAULT);
        try {
            String where;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Monitor FPV");
                ContentResolver cr = getContext().getContentResolver();
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("MediaStore");
                try (OutputStream os = cr.openOutputStream(uri)) {
                    if (os == null) throw new Exception("MediaStore");
                    os.write(bytes);
                }
                where = "Descargas/Monitor FPV/" + name;
            } else {
                File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                File f = new File(dir, name);
                try (FileOutputStream os = new FileOutputStream(f)) {
                    os.write(bytes);
                }
                where = f.getAbsolutePath();
            }
            JSObject ret = new JSObject();
            ret.put("path", where);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("No se pudo guardar: " + e.getMessage());
        }
    }
}
