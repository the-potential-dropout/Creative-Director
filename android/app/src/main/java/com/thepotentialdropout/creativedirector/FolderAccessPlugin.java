package com.thepotentialdropout.creativedirector;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.documentfile.provider.DocumentFile;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Lets Creative Director save into a folder the user picks (internal storage or a microSD card)
 * using Android's Storage Access Framework, and save exports into the public Downloads folder.
 */
@CapacitorPlugin(name = "FolderAccess")
public class FolderAccessPlugin extends Plugin {

    private static final String[] SUBFOLDERS = { "Animations", "Fonts", "Palettes", "Looks", "Videos", "Brand Kits", "Math", "Overlays" };

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(call, intent, "folderPicked");
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("cancelled");
            return;
        }
        Uri tree = data.getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(tree,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException e) {
            call.reject("Permission to that folder was not granted");
            return;
        }
        DocumentFile root = DocumentFile.fromTreeUri(getContext(), tree);
        if (root == null) {
            call.reject("That folder can't be used");
            return;
        }
        for (String d : SUBFOLDERS) dir(root, d, true);
        JSObject r = new JSObject();
        r.put("uri", tree.toString());
        r.put("name", root.getName() != null ? root.getName() : "Chosen folder");
        call.resolve(r);
    }

    private DocumentFile dir(DocumentFile parent, String name, boolean create) {
        if (parent == null) return null;
        DocumentFile f = parent.findFile(name);
        if (f != null && f.isDirectory()) return f;
        return create ? parent.createDirectory(name) : null;
    }

    private DocumentFile root(PluginCall call) {
        String u = call.getString("uri");
        if (u == null) return null;
        return DocumentFile.fromTreeUri(getContext(), Uri.parse(u));
    }

    /** Resolve "Sub/file.ext" under the root. */
    private DocumentFile resolve(DocumentFile root, String path, boolean create) {
        if (root == null || path == null) return null;
        String[] parts = path.split("/");
        DocumentFile cur = root;
        for (int i = 0; i < parts.length - 1; i++) {
            cur = dir(cur, parts[i], create);
            if (cur == null) return null;
        }
        String name = parts[parts.length - 1];
        DocumentFile f = cur.findFile(name);
        if (f == null && create) f = cur.createFile("application/octet-stream", name);
        return f;
    }

    private byte[] decode(PluginCall call) {
        String data = call.getString("data", "");
        if ("base64".equals(call.getString("encoding"))) return Base64.decode(data, Base64.DEFAULT);
        return data.getBytes(StandardCharsets.UTF_8);
    }

    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    @PluginMethod
    public void writeFile(PluginCall call) {
        try {
            DocumentFile f = resolve(root(call), call.getString("path"), true);
            if (f == null) {
                call.reject("Could not create the file. Choose the folder again in Storage.");
                return;
            }
            byte[] bytes = decode(call);
            ContentResolver cr = getContext().getContentResolver();
            OutputStream os;
            try {
                os = cr.openOutputStream(f.getUri(), "wt");
            } catch (Exception e) {
                os = cr.openOutputStream(f.getUri(), "w");
            }
            if (os == null) {
                call.reject("Could not write the file");
                return;
            }
            try {
                os.write(bytes);
            } finally {
                os.close();
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Could not write the file");
        }
    }

    @PluginMethod
    public void readFile(PluginCall call) {
        try {
            DocumentFile f = resolve(root(call), call.getString("path"), false);
            if (f == null) {
                call.reject("File not found");
                return;
            }
            InputStream in = getContext().getContentResolver().openInputStream(f.getUri());
            if (in == null) {
                call.reject("Could not read the file");
                return;
            }
            byte[] bytes;
            try {
                bytes = readAll(in);
            } finally {
                in.close();
            }
            JSObject r = new JSObject();
            r.put("data", new String(bytes, StandardCharsets.UTF_8));
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Could not read the file");
        }
    }

    @PluginMethod
    public void list(PluginCall call) {
        try {
            DocumentFile d = dir(root(call), call.getString("dir", ""), true);
            JSArray files = new JSArray();
            if (d != null) {
                for (DocumentFile f : d.listFiles()) {
                    if (!f.isFile() || f.getName() == null) continue;
                    JSObject o = new JSObject();
                    o.put("name", f.getName());
                    o.put("mtime", f.lastModified());
                    files.put(o);
                }
            }
            JSObject r = new JSObject();
            r.put("files", files);
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Could not list the folder");
        }
    }

    @PluginMethod
    public void deleteFile(PluginCall call) {
        try {
            DocumentFile f = resolve(root(call), call.getString("path"), false);
            if (f != null) f.delete();
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Could not delete the file");
        }
    }

    /** Save an export into Downloads/Creative Director. */
    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String name = call.getString("name", "export");
        String mime = call.getString("mime", "application/octet-stream");
        try {
            byte[] bytes = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            String shown;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = getContext().getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Creative Director");
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new Exception("Could not create the download");
                OutputStream os = cr.openOutputStream(uri);
                if (os == null) throw new Exception("Could not write the download");
                try {
                    os.write(bytes);
                } finally {
                    os.close();
                }
                v.clear();
                v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(uri, v, null, null);
                shown = "Download/Creative Director";
            } else {
                File dirF = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Creative Director");
                if (!dirF.exists() && !dirF.mkdirs()) throw new Exception("Could not create the Downloads folder");
                File out = new File(dirF, name);
                FileOutputStream fos = new FileOutputStream(out);
                try {
                    fos.write(bytes);
                } finally {
                    fos.close();
                }
                shown = "Download/Creative Director";
            }
            JSObject r = new JSObject();
            r.put("path", shown);
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Could not save to Downloads");
        }
    }
}
