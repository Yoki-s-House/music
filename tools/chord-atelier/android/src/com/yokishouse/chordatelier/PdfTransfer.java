package com.yokishouse.chordatelier;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.UUID;

/** Bounded, tokenized transfer from the bundled page to an app-private PDF file. */
public final class PdfTransfer {
    public static final int MAX_BYTES = 20 * 1024 * 1024;
    private final File directory;
    private File file;
    private FileOutputStream stream;
    private String token, displayName, mode;
    private int expected, received;

    public PdfTransfer(File directory) { this.directory = directory; }

    public synchronized String begin(String name, String action, int size) throws IOException {
        if (stream != null) throw new IllegalStateException("A transfer is already active");
        if (!"save".equals(action) && !"share".equals(action)) throw new IllegalArgumentException("Invalid action");
        if (size < 5 || size > MAX_BYTES) throw new IllegalArgumentException("Invalid PDF size");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Cannot create PDF cache");
        token = UUID.randomUUID().toString();
        file = new File(directory, token + ".pdf");
        stream = new FileOutputStream(file);
        displayName = safeName(name);
        mode = action;
        expected = size;
        received = 0;
        return token;
    }

    public synchronized boolean append(String id, String encoded) throws IOException {
        if (stream == null || !token.equals(id)) return false;
        try {
            if (encoded == null || encoded.length() > 49152) throw new IOException("PDF chunk too large");
            byte[] bytes = Base64.getDecoder().decode(encoded);
            if (received == 0 && (bytes.length < 5 || bytes[0] != '%' || bytes[1] != 'P'
                    || bytes[2] != 'D' || bytes[3] != 'F' || bytes[4] != '-')) throw new IOException("Invalid PDF header");
            if (received + bytes.length > expected) throw new IOException("PDF exceeds declared size");
            stream.write(bytes);
            received += bytes.length;
            return true;
        } catch (IllegalArgumentException | IOException error) {
            cancel(id);
            throw new IOException("PDF transfer rejected", error);
        }
    }

    public synchronized Result finish(String id) throws IOException {
        if (stream == null || !token.equals(id)) throw new IOException("Unknown PDF transfer");
        if (received != expected) { cancel(id); throw new IOException("Incomplete PDF transfer"); }
        stream.close();
        stream = null;
        try (FileOutputStream nameStream = new FileOutputStream(new File(directory, file.getName() + ".name"))) {
            nameStream.write(displayName.getBytes(StandardCharsets.UTF_8));
        }
        Result result = new Result(file, displayName, mode);
        token = null;
        file = null;
        return result;
    }

    public synchronized void cancel(String id) {
        if (token == null || !token.equals(id)) return;
        if (stream != null) try { stream.close(); } catch (IOException ignored) {}
        if (file != null) file.delete();
        stream = null;
        file = null;
        token = null;
    }

    public synchronized void close() { if (token != null) cancel(token); }

    public static String safeName(String name) {
        String result = name == null ? "双轨编排.pdf" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        if (result.isEmpty()) result = "双轨编排.pdf";
        if (result.length() > 100) result = result.substring(0, 96) + ".pdf";
        if (!result.toLowerCase(java.util.Locale.ROOT).endsWith(".pdf")) result += ".pdf";
        return result;
    }

    public static final class Result {
        public final File file;
        public final String displayName, mode;
        Result(File file, String displayName, String mode) {
            this.file = file; this.displayName = displayName; this.mode = mode;
        }
    }
}
