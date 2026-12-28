package cloud.temestudo.finder;
import android.app.Activity; import android.content.Intent; import android.os.Bundle; import android.widget.TextView;
/** proto4925://go?tv=<ip>&hash=<infoHash>&file=<n>, and proto4925://end */
public class Main extends Activity {
  @Override protected void onCreate(Bundle b) { super.onCreate(b); TextView t = new TextView(this); t.setText("Prototipo 4925"); setContentView(t); take(getIntent()); }
  @Override protected void onNewIntent(Intent i) { take(i); }
  private void take(Intent i) {
    if (i.getData() == null) return;
    Intent s = new Intent(this, Serve.class).setData(i.getData());
    if ("end".equals(i.getData().getHost())) stopService(s); else startForegroundService(s);
  }
}
