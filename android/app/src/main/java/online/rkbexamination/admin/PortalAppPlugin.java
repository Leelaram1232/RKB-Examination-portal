package online.rkbexamination.admin;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;

import androidx.annotation.RequiresApi;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** What a web page cannot do by itself inside an app: save, open, share and print. Used by src/lib/androidApp.ts. */
@CapacitorPlugin(name = "PortalApp")
public class PortalAppPlugin extends Plugin {

    private static final String FOLDER = Environment.DIRECTORY_DOWNLOADS + "/RKB Exams";
    private static final int MAX_SHARED_BYTES = 40 * 1024 * 1024;

    /** A file another app shared with this one, until the page takes it. */
    static volatile Uri shared;

    /** Saves to Downloads/RKB Exams. Android 9 and older would need a permission: there the share screen opens instead. */
    @PluginMethod
    public void save(PluginCall call) {
        String name = safeName(call.getString("name"));
        String type = call.getString("type", "application/octet-stream");
        try {
            byte[] bytes = bytesOf(call);
            JSObject reply = new JSObject();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                reply.put("uri", saveToDownloads(name, type, bytes).toString());
                reply.put("folder", FOLDER);
                call.resolve(reply);
            } else {
                shareUri(call, cached(name, bytes), name, type);
            }
        } catch (Exception e) {
            call.reject("The file could not be saved: " + e.getMessage(), e);
        }
    }

    /** Opens a file that save() stored. */
    @PluginMethod
    public void open(PluginCall call) {
        Uri uri = Uri.parse(call.getString("uri", ""));
        if (!"content".equals(uri.getScheme()) || !MediaStore.AUTHORITY.equals(uri.getAuthority())) {
            call.reject("Only files saved by this app can be opened");
            return;
        }
        Intent view = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, call.getString("type", "*/*"))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        start(call, view, "No app on this phone can open this file");
    }

    /** The Android share screen (WhatsApp, Gmail, Drive...) for a file, or for a text when there is no file. */
    @PluginMethod
    public void share(PluginCall call) {
        try {
            if (call.getString("data") != null) {
                String name = safeName(call.getString("name"));
                shareUri(call, cached(name, bytesOf(call)), name, call.getString("type", "application/octet-stream"));
                return;
            }
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType("text/plain")
                .putExtra(Intent.EXTRA_SUBJECT, call.getString("title", ""))
                .putExtra(Intent.EXTRA_TEXT, call.getString("text", ""));
            start(call, Intent.createChooser(send, null), "No app to share with");
        } catch (Exception e) {
            call.reject("Sharing did not work: " + e.getMessage(), e);
        }
    }

    /** The page that is on the screen, to a printer or as a PDF. */
    @PluginMethod
    public void print(PluginCall call) {
        String name = safeName(call.getString("name", "RKB Exams"));
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager printer = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                printer.print(name, getBridge().getWebView().createPrintDocumentAdapter(name),
                    new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                call.resolve();
            } catch (Exception e) {
                call.reject("Printing is not available on this phone", e);
            }
        });
    }

    /** The file another app shared, once. Empty when there is none. */
    @PluginMethod
    public void takeShared(PluginCall call) {
        Uri uri = shared;
        shared = null;
        JSObject reply = new JSObject();
        if (uri == null) {
            call.resolve(reply);
            return;
        }
        // Another app must not make this app read its own private files.
        if (!"content".equals(uri.getScheme()) || String.valueOf(uri.getAuthority()).startsWith(getContext().getPackageName())) {
            call.reject("This file cannot be read");
            return;
        }
        ContentResolver files = getContext().getContentResolver();
        try (InputStream in = files.openInputStream(uri)) {
            if (in == null) throw new IOException("empty");
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] part = new byte[65536];
            for (int n; (n = in.read(part)) > 0; ) {
                all.write(part, 0, n);
                if (all.size() > MAX_SHARED_BYTES) {
                    call.reject("This file is larger than 40 MB");
                    return;
                }
            }
            reply.put("name", nameOf(files, uri));
            reply.put("type", files.getType(uri));
            reply.put("data", Base64.encodeToString(all.toByteArray(), Base64.NO_WRAP));
            call.resolve(reply);
        } catch (Exception e) {
            call.reject("The shared file could not be read", e);
        }
    }

    private static String nameOf(ContentResolver files, Uri uri) {
        try (Cursor c = files.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (Exception ignored) {
            // The name is only shown.
        }
        return "Shared file";
    }

    private static String safeName(String name) {
        String safe = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        while (safe.startsWith(".")) safe = safe.substring(1);
        return safe.isEmpty() ? "file" : safe;
    }

    private static byte[] bytesOf(PluginCall call) throws IOException {
        String data = call.getString("data");
        if (data == null || data.isEmpty()) throw new IOException("the file is empty");
        return Base64.decode(data, Base64.DEFAULT);
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private Uri saveToDownloads(String name, String type, byte[] bytes) throws IOException {
        ContentResolver files = getContext().getContentResolver();
        ContentValues about = new ContentValues();
        about.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        about.put(MediaStore.MediaColumns.MIME_TYPE, type);
        about.put(MediaStore.MediaColumns.RELATIVE_PATH, FOLDER);
        about.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = files.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about);
        if (uri == null) throw new IOException("Downloads cannot be used");
        try (OutputStream out = files.openOutputStream(uri)) {
            if (out == null) throw new IOException("Downloads cannot be used");
            out.write(bytes);
        } catch (IOException e) {
            files.delete(uri, null, null); // no half file stays behind
            throw e;
        }
        about.clear();
        about.put(MediaStore.MediaColumns.IS_PENDING, 0);
        files.update(uri, about, null, null);
        return uri;
    }

    /** A copy other apps may read. The copies of earlier shares are deleted. */
    private Uri cached(String name, byte[] bytes) throws IOException {
        File folder = new File(getContext().getCacheDir(), "shared");
        File[] old = folder.listFiles();
        if (old != null) for (File f : old) f.delete();
        if (!folder.exists() && !folder.mkdirs()) throw new IOException("no space");
        File file = new File(folder, name);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(bytes);
        }
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
    }

    private void shareUri(PluginCall call, Uri uri, String name, String type) {
        Intent send = new Intent(Intent.ACTION_SEND)
            .setType(type)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_SUBJECT, name)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        send.setClipData(ClipData.newRawUri(name, uri));
        start(call, Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "No app to share with");
    }

    private void start(PluginCall call, Intent intent, String problem) {
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                call.reject(problem, e);
            }
        });
    }
}
