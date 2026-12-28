package cloud.temestudo.finder.prototype4922;
import java.io.*;import java.util.*;import java.util.function.*;import javax.net.ssl.*;import org.json.*;
/** Cast v2: TLS on 8009, 4-byte length, CastMessage, JSON inside. Launches a receiver and talks on Finder's channel. */
final class Cast implements Closeable {
  static final String APP="1757CE0E",CHANNEL="urn:x-cast:cloud.temestudo.finder",NS="urn:x-cast:com.google.cast.";
  final SSLSocket s;final DataInputStream in;final Consumer<String> log;int id;String session,transport;
  Cast(String host,int port,Consumer<String> log)throws Exception{this.log=log;s=Tls.open(host,port,null);in=new DataInputStream(s.getInputStream());connect("receiver-0");
    // The device drops a sender that is quiet for some seconds, also between the buttons.
    Thread beat=new Thread(()->{try{while(!s.isClosed()){send("receiver-0",NS+"tp.heartbeat",new JSONObject().put("type","PING"));Thread.sleep(4000);}}catch(Exception e){log.accept("cast: connection over");}});beat.setDaemon(true);beat.start();}
  synchronized void send(String to,String ns,JSONObject d)throws Exception{byte[] b=new Wire().num(1,0).text(2,"sender-4922").text(3,to).text(4,ns).num(5,0).text(6,d.toString()).done();
    ByteArrayOutputStream o=new ByteArrayOutputStream();new DataOutputStream(o).writeInt(b.length);o.write(b);s.getOutputStream().write(o.toByteArray());}
  void connect(String to)throws Exception{send(to,NS+"tp.connection",new JSONObject().put("type","CONNECT"));}
  void receiver(JSONObject d)throws Exception{send("receiver-0",NS+"receiver",d.put("requestId",++id));}
  /** Reads until `until` says so; keeps the session of Finder's receiver. */
  void read(long ms,Predicate<JSONObject> until)throws Exception{long end=System.currentTimeMillis()+ms;
    while(System.currentTimeMillis()<end){s.setSoTimeout((int)Math.max(1,end-System.currentTimeMillis()));Map<Integer,Object> m;
      try{m=Wire.read(Wire.take(in,in.readInt()));}catch(java.net.SocketTimeoutException e){return;}
      if(!(m.get(6) instanceof byte[]))continue;String from=new String((byte[])m.get(2),"UTF-8"),ns=new String((byte[])m.get(4),"UTF-8");JSONObject d=new JSONObject(new String((byte[])m.get(6),"UTF-8"));String t=d.optString("type");
      if(t.equals("PONG"))continue;if(t.equals("PING")){send(from,NS+"tp.heartbeat",new JSONObject().put("type","PONG"));continue;}
      if(t.equals("RECEIVER_STATUS")){session=transport=null;JSONArray a=d.getJSONObject("status").optJSONArray("applications");String on="none";
        for(int i=0;a!=null&&i<a.length();i++){JSONObject x=a.getJSONObject(i);on=x.optString("displayName")+" "+x.optString("appId")+" idle="+x.optBoolean("isIdleScreen");if(APP.equals(x.optString("appId"))){session=x.optString("sessionId");transport=x.optString("transportId");}}
        log.accept("cast status: "+on);}
      else log.accept("cast "+(ns.equals(CHANNEL)?"finder ":"")+t+(d.has("reason")?" "+d.optString("reason"):"")+(ns.equals(CHANNEL)?" "+d:""));
      if(until.test(d))return;}}
  public void close()throws IOException{s.close();}
}
