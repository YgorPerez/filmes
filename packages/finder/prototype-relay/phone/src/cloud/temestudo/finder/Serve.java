package cloud.temestudo.finder;
import android.app.*; import android.content.*; import android.net.*; import android.net.wifi.WifiManager; import android.os.*; import android.util.Log;
import java.io.*; import java.net.*; import java.nio.charset.StandardCharsets; import java.security.SecureRandom; import org.json.*;
/** The engine on the loopback, and a relay on the Wi-Fi address that one TV and one secret path open. */
public class Serve extends Service {
  static final String T = "proto4925";
  private ServerSocket door; private PowerManager.WakeLock cpu; private WifiManager.WifiLock wifi; private volatile boolean on;
  @Override public IBinder onBind(Intent i) { return null; }
  @Override public int onStartCommand(Intent i, int f, int id) {
    NotificationManager n = getSystemService(NotificationManager.class);
    n.createNotificationChannel(new NotificationChannel("p", "Prototipo", NotificationManager.IMPORTANCE_LOW));
    startForeground(1, new Notification.Builder(this, "p").setSmallIcon(android.R.drawable.stat_sys_upload).setContentTitle("Prototipo 4925").build());
    if (on) return START_NOT_STICKY;
    on = true;
    cpu = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, T); cpu.acquire(30 * 60_000L);
    wifi = getSystemService(WifiManager.class).createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, T); wifi.acquire();
    Uri u = i.getData();
    new Thread(() -> { try { go(u.getQueryParameter("tv"), u.getQueryParameter("hash"), u.getQueryParameter("file")); } catch (Exception e) { Log.e(T, "failed", e); } }).start();
    return START_NOT_STICKY;
  }
  @Override public void onDestroy() {
    on = false; try { if (door != null) door.close(); } catch (IOException e) { Log.w(T, "close " + e); }
    TorrentEngineNative.stop(); wifi.release(); cpu.release(); Log.i(T, "ended"); android.os.Process.killProcess(android.os.Process.myPid());
  }
  private void go(String tv, String hash, String file) throws Exception {
    int port; try (ServerSocket s = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) { port = s.getLocalPort(); }
    File dir = new File(getFilesDir(), "engine"); dir.mkdirs();
    String set = new JSONObject().put("APP_PATH", dir.getPath()).put("RIVULET_CACHE_ROOT", new File(getCacheDir(), "engine").getPath()).put("BIND_ADDRESS", "127.0.0.1")
      .put("HTTP_PORT", "" + port).put("HTTPS_PORT", "0").put("RIVULET_MEMORY_CACHE_SIZE", "" + (64L << 20)).put("RIVULET_TORRENT_IDLE_TIMEOUT", "900").put("RIVULET_LOG_LEVEL", "warn").toString();
    long t = SystemClock.elapsedRealtime();
    new Thread(null, () -> Log.i(T, "engine exit " + TorrentEngineNative.start(new File(dir, "log").getPath(), set)), "engine", 32L << 20).start();
    String base = "http://127.0.0.1:" + port;
    for (int k = 0; ; k++) { try { if (((HttpURLConnection) new URL(base + "/settings").openConnection()).getResponseCode() == 200) break; } catch (IOException e) { if (k > 100) throw e; } Thread.sleep(100); }
    Log.i(T, "engine up " + (SystemClock.elapsedRealtime() - t) + " ms");
    HttpURLConnection c = (HttpURLConnection) new URL(base + "/" + hash + "/create").openConnection();
    c.setDoOutput(true); c.setReadTimeout(90_000); c.setRequestProperty("content-type", "application/json");
    JSONArray sources = new JSONArray().put("tracker:udp://tracker.opentrackr.org:1337/announce").put("tracker:udp://explodie.org:6969").put("tracker:udp://tracker.torrent.eu.org:451/announce").put("dht:" + hash);
    c.getOutputStream().write(new JSONObject().put("torrent", new JSONObject().put("infoHash", hash)).put("peerSearch", new JSONObject().put("sources", sources).put("min", 40).put("max", 150)).put("guessFileIdx", file == null).toString().getBytes());
    int code = c.getResponseCode();
    JSONObject got = code == 200 ? new JSONObject(text(c.getInputStream())) : null;
    Log.i(T, "create " + code + " after " + (SystemClock.elapsedRealtime() - t) + " ms, file " + (got == null ? null : got.opt("guessedFileIdx")));
    if (got == null) return;
    String path = "/" + hash + "/" + (file != null ? file : "" + got.getInt("guessedFileIdx"));
    byte[] raw = new byte[16]; new SecureRandom().nextBytes(raw); StringBuilder key = new StringBuilder(); for (byte b : raw) key.append(String.format("%02x", b));
    ConnectivityManager net = getSystemService(ConnectivityManager.class); InetAddress mine = null;
    // The Wi-Fi's own network, never the default one: a VPN may be that.
    for (Network w : net.getAllNetworks()) { NetworkCapabilities a = net.getNetworkCapabilities(w); if (a != null && a.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !a.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) for (LinkAddress l : net.getLinkProperties(w).getLinkAddresses()) if (l.getAddress() instanceof Inet4Address) mine = l.getAddress(); }
    door = new ServerSocket(48926, 16, mine);
    try (FileWriter w = new FileWriter(new File(getFilesDir(), "url"))) { w.write("http://" + mine.getHostAddress() + ":" + door.getLocalPort() + "/" + key + "/film.mp4"); }
    Log.i(T, "ready");
    while (on) { Socket s; try { s = door.accept(); } catch (IOException e) { break; } new Thread(() -> serve(s, tv, "/" + key + "/film.mp4", base + path)).start(); }
  }
  private void serve(Socket s, String tv, String open, String from) {
    long sent = 0, began = SystemClock.elapsedRealtime(); String range = null;
    try (Socket x = s) {
      // Before a byte is read: only the TV of this cast.
      if (!s.getInetAddress().getHostAddress().equals(tv)) { Log.i(T, "closed on another device"); return; }
      s.setSoTimeout(60_000);
      BufferedReader r = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.US_ASCII)); String first = r.readLine(), l;
      while ((l = r.readLine()) != null && !l.isEmpty()) if (l.toLowerCase().startsWith("range:")) range = l.substring(6).trim();
      OutputStream o = s.getOutputStream(); String[] q = first == null ? new String[0] : first.split(" ");
      if (q.length < 2 || !(q[0].equals("GET") || q[0].equals("HEAD")) || !q[1].equals(open)) { Log.i(T, "404"); o.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes()); return; }
      HttpURLConnection c = (HttpURLConnection) new URL(from).openConnection(); c.setRequestMethod(q[0]); c.setReadTimeout(90_000); c.setRequestProperty("Accept-Encoding", "identity"); if (range != null) c.setRequestProperty("Range", range);
      int code = c.getResponseCode(); StringBuilder h = new StringBuilder("HTTP/1.1 " + code + " x\r\nConnection: close\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nContent-Type: video/mp4\r\n");
      for (String k : new String[] {"Content-Length", "Content-Range"}) if (c.getHeaderField(k) != null) h.append(k).append(": ").append(c.getHeaderField(k)).append("\r\n");
      o.write(h.append("\r\n").toString().getBytes()); Log.i(T, "TV " + q[0] + " " + range + " -> " + code + " first byte " + (SystemClock.elapsedRealtime() - began) + " ms");
      if (code < 300 && q[0].equals("GET")) { InputStream in = c.getInputStream(); byte[] b = new byte[65536]; int n; try { while ((n = in.read(b)) > 0) { o.write(b, 0, n); sent += n; } } finally { c.disconnect(); } }
    } catch (IOException e) { Log.i(T, "cut " + e.getClass().getSimpleName()); }
    if (range != null) Log.i(T, "sent " + sent + " in " + (SystemClock.elapsedRealtime() - began) + " ms");
  }
  private static String text(InputStream i) throws IOException { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; int n; while ((n = i.read(b)) > 0) o.write(b, 0, n); return o.toString("UTF-8"); }
}
