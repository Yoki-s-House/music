package com.yokishouse.chordatelier;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** Only exact, temporary PDF URIs explicitly granted by the share intent are readable. */
public final class PdfProvider extends ContentProvider {
    public static final String AUTHORITY = "com.yokishouse.chordatelier.exports";
    @Override public boolean onCreate() { return true; }

    private File resolve(Uri uri) throws FileNotFoundException {
        if (!"content".equals(uri.getScheme()) || !AUTHORITY.equals(uri.getAuthority())
                || uri.getPathSegments().size() != 1) throw new FileNotFoundException("Invalid PDF URI");
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("[0-9a-f-]{36}\\.pdf")) throw new FileNotFoundException("Invalid PDF name");
        File directory = new File(getContext().getCacheDir(), "pdf-exports");
        File file = new File(directory, name);
        try {
            if (!file.getCanonicalFile().getParentFile().equals(directory.getCanonicalFile()) || !file.isFile())
                throw new FileNotFoundException("PDF not found");
        } catch (IOException error) { throw new FileNotFoundException("PDF unavailable"); }
        return file;
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("PDFs are read only");
        return ParcelFileDescriptor.open(resolve(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public String getType(Uri uri) { return "application/pdf"; }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String order) {
        try {
            File file = resolve(uri);
            String name = file.getName();
            File label = new File(file.getParentFile(), file.getName() + ".name");
            if (label.isFile() && label.length() <= 512) {
                try (FileInputStream input = new FileInputStream(label)) {
                    byte[] bytes = new byte[(int)label.length()];
                    int read = input.read(bytes);
                    if (read > 0) name = new String(bytes, 0, read, StandardCharsets.UTF_8);
                }
            }
            String[] columns = projection == null ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : projection;
            MatrixCursor cursor = new MatrixCursor(columns);
            MatrixCursor.RowBuilder row = cursor.newRow();
            for (String column : columns) {
                if (OpenableColumns.DISPLAY_NAME.equals(column)) row.add(name);
                else if (OpenableColumns.SIZE.equals(column)) row.add(file.length());
                else row.add(null);
            }
            return cursor;
        } catch (IOException error) { return null; }
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException("Read only"); }
    @Override public int update(Uri uri, ContentValues values, String where, String[] args) { throw new UnsupportedOperationException("Read only"); }
    @Override public int delete(Uri uri, String where, String[] args) { throw new UnsupportedOperationException("Read only"); }
}
