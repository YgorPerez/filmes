package cloud.temestudo.finder.prototype4922;
import java.io.*;import java.math.BigInteger;import java.security.*;import java.security.cert.X509Certificate;import java.security.interfaces.RSAPublicKey;import java.util.*;import java.util.function.*;import javax.net.ssl.*;
/** Android TV Remote v2: pairing on 6467 (Polo), commands on 6466. Varint length, then the message. */
final class TvRemote {
  static void write(SSLSocket s,Wire w)throws IOException{byte[] b=w.done();ByteArrayOutputStream o=new ByteArrayOutputStream();Wire.varint(o,b.length);o.write(b);s.getOutputStream().write(o.toByteArray());}
  static Map<Integer,Object> read(SSLSocket s)throws IOException{InputStream i=s.getInputStream();return Wire.read(Wire.take(i,(int)Wire.varint(i)));}
  static Wire polo()throws IOException{return new Wire().num(1,2).num(2,200);}
  static Wire hex()throws IOException{return new Wire().num(1,3).num(2,6);}
  /** Step 1: the TV shows six hex digits. Give the socket to `finish` with them. */
  static SSLSocket pair(String host,Consumer<String> log)throws Exception{SSLSocket s=Tls.open(host,6467,Tls.keys());
    step(s,polo().msg(10,new Wire().text(1,"atvremote").text(2,"Finder")),11);step(s,polo().msg(20,new Wire().msg(1,hex()).num(3,1)),20);step(s,polo().msg(30,new Wire().msg(1,hex()).num(2,1)),31);
    log.accept("pairing: the TV shows the code");s.setSoTimeout(120000);return s;}
  static void step(SSLSocket s,Wire w,int want)throws Exception{write(s,w);Map<Integer,Object> m=read(s);if(!Long.valueOf(200).equals(m.get(2))||!m.containsKey(want))throw new IOException("pairing step "+want+" status "+m.get(2));}
  static byte[] raw(BigInteger n){byte[] b=n.toByteArray();return b[0]==0?Arrays.copyOfRange(b,1,b.length):b;}
  static void finish(SSLSocket s,String code)throws Exception{MessageDigest h=MessageDigest.getInstance("SHA-256");
    for(X509Certificate c:new X509Certificate[]{Tls.own(),(X509Certificate)s.getSession().getPeerCertificates()[0]}){RSAPublicKey k=(RSAPublicKey)c.getPublicKey();h.update(raw(k.getModulus()));h.update(raw(k.getPublicExponent()));}
    h.update(raw(new BigInteger("1"+code.substring(2),16)),1,2);byte[] d=h.digest();if((d[0]&255)!=Integer.parseInt(code.substring(0,2),16))throw new IOException("wrong code");
    step(s,polo().msg(40,new Wire().bytes(1,d)),41);s.close();}
  /** Opens `link` on the TV. PING, KEY, POWER, VOLUME and APP_LINK, without IME: that shows a keyboard notice on some TVs. */
  static void open(String host,String link,Consumer<String> log)throws Exception{int on=1|2|32|64|512;
    try(SSLSocket s=Tls.open(host,6466,Tls.keys())){long end=System.currentTimeMillis()+8000;boolean sent=false;s.setSoTimeout(8000);
      while(System.currentTimeMillis()<end){Map<Integer,Object> m=read(s);
        if(m.containsKey(1)){Map<Integer,Object> c=Wire.read((byte[])m.get(1));on&=((Long)c.get(1)).intValue();log.accept("remote: features "+c.get(1)+" appLink="+((on&512)!=0));
          write(s,new Wire().msg(1,new Wire().num(1,on).msg(2,new Wire().num(3,1).text(4,"1").text(5,"finder").text(6,"1"))));}
        else if(m.containsKey(2))write(s,new Wire().msg(2,new Wire().num(1,on)));
        else if(m.containsKey(8))write(s,new Wire().msg(9,new Wire().num(1,(Long)Wire.read((byte[])m.get(8)).get(1))));
        else if(m.containsKey(3))log.accept("remote: error from the TV");
        else if(m.containsKey(40)&&!sent){sent=true;log.accept("remote: started, awake="+Wire.read((byte[])m.get(40)).get(1));write(s,new Wire().msg(90,new Wire().text(1,link)));log.accept("remote: sent "+link);end=System.currentTimeMillis()+6000;}
      }}}
}
