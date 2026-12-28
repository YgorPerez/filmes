package cloud.temestudo.finder.prototype4922;
import android.app.Activity;import android.net.*;import android.net.nsd.*;import android.os.Bundle;import android.util.Log;import android.widget.*;import java.util.*;import java.util.concurrent.*;import javax.net.ssl.SSLSocket;import org.json.*;
/** PROTOTYPE #4922: one screen, five buttons and a log. Nothing is kept but the pairing key, in the Android Keystore. */
public class Main extends Activity {
  TextView log;String cast,tv;int castPort;SSLSocket pairing;Cast open;final ExecutorService work=Executors.newSingleThreadExecutor();
  static final String FILM="tt0111161";
  void say(String t){Log.i("proto4922",t);runOnUiThread(()->log.append(t+"\n"));}
  interface Job{void run()throws Exception;}
  Button button(LinearLayout l,String t,Job j){Button b=new Button(this);b.setText(t);b.setOnClickListener(v->work.execute(()->{try{j.run();}catch(Throwable e){say(t+": "+e.getClass().getSimpleName()+" "+e.getMessage());}}));l.addView(b);return b;}
  public void onCreate(Bundle b){super.onCreate(b);LinearLayout l=new LinearLayout(this);l.setOrientation(1);l.setPadding(20,320,20,20);EditText code=new EditText(this);code.setHint("codigo da TV");
    button(l,"1 Procurar",()->{find("_googlecast._tcp",true,false);find("_androidtvremote2._tcp",false,false);});
    button(l,"1b Procurar no Wi-Fi",()->{find("_googlecast._tcp",true,true);find("_androidtvremote2._tcp",false,true);});
    button(l,"2 Transmitir",()->{open=new Cast(cast,castPort,this::say);open.receiver(new JSONObject().put("type","GET_STATUS"));open.read(4000,d->true);long t=System.currentTimeMillis();open.receiver(new JSONObject().put("type","LAUNCH").put("appId",Cast.APP));
      open.read(20000,d->open.transport!=null||d.optString("type").startsWith("LAUNCH_ERROR"));if(open.transport==null)return;say("launched in "+(System.currentTimeMillis()-t)+" ms");open.connect(open.transport);
      open.send(open.transport,Cast.CHANNEL,new JSONObject().put("type","hello"));open.read(6000,d->d.optString("type").equals("idle"));
      // A false code on purpose: without a grant the receiver must refuse.
      open.send(open.transport,Cast.CHANNEL,new JSONObject().put("type","title").put("film",FILM).put("code","prototype-no-grant").put("named",new JSONObject().put("title","Protótipo")));open.read(12000,d->d.optString("type").equals("idle"));});
    button(l,"3 Encerrar",()->{open.receiver(new JSONObject().put("type","STOP").put("sessionId",open.session));open.read(3000,d->open.session==null);open.close();});
    button(l,"4 Parear",()->pairing=TvRemote.pair(tv,this::say));l.addView(code);
    button(l,"5 Enviar codigo",()->{TvRemote.finish(pairing,code.getText().toString().trim());say("paired");});
    button(l,"6 Abrir o Finder",()->TvRemote.open(tv,"https://finder.temestudo.cloud/sessoes",this::say));
    log=new TextView(this);ScrollView s=new ScrollView(this);s.addView(log);l.addView(s);setContentView(l);}
  void find(String type,boolean isCast,boolean wifi){NsdManager n=(NsdManager)getSystemService(NSD_SERVICE);NsdManager.DiscoveryListener heard=new NsdManager.DiscoveryListener(){
    public void onStartDiscoveryFailed(String t,int e){say("discovery failed "+e);}public void onStopDiscoveryFailed(String t,int e){}public void onDiscoveryStarted(String t){say("searching "+t);}public void onDiscoveryStopped(String t){}public void onServiceLost(NsdServiceInfo i){}
    public void onServiceFound(NsdServiceInfo i){n.resolveService(i,new NsdManager.ResolveListener(){public void onResolveFailed(NsdServiceInfo x,int e){say("resolve failed "+e);}
      public void onServiceResolved(NsdServiceInfo x){String h=x.getHost().getHostAddress();byte[] fn=x.getAttributes().get("fn");if(isCast){cast=h;castPort=x.getPort();}else tv=h;say((isCast?"cast: ":"tv remote: ")+(fn==null?x.getServiceName():new String(fn))+" "+h+":"+x.getPort());}});}};
    // "1b": the Wi-Fi by name, to compare with a phone whose default network is a VPN.
    ConnectivityManager c=(ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
    if(wifi)for(Network w:c.getAllNetworks()){NetworkCapabilities k=c.getNetworkCapabilities(w);if(k!=null&&k.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)&&!k.hasTransport(NetworkCapabilities.TRANSPORT_VPN)&&android.os.Build.VERSION.SDK_INT>=33){say("on the Wi-Fi network");n.discoverServices(type,NsdManager.PROTOCOL_DNS_SD,w,Runnable::run,heard);return;}}
    n.discoverServices(type,NsdManager.PROTOCOL_DNS_SD,heard);}
}
