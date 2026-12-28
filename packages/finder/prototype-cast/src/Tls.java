package cloud.temestudo.finder.prototype4922;
import android.security.keystore.*;import java.math.BigInteger;import java.net.*;import java.security.*;import java.security.cert.*;import java.util.*;import javax.net.ssl.*;import javax.security.auth.x500.X500Principal;
/** Neither device has a certificate a public authority signed. Cast: trusted for this LAN only. TV remote: ours is the pairing. */
final class Tls {
  static final String ALIAS="tv-remote-4922";
  static SSLSocket open(String host,int port,KeyManager[] keys)throws Exception{SSLContext c=SSLContext.getInstance("TLS");c.init(keys,new TrustManager[]{new X509TrustManager(){
      public void checkClientTrusted(X509Certificate[] a,String b){}public void checkServerTrusted(X509Certificate[] a,String b){}public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}}},null);
    Socket raw=new Socket();raw.connect(new InetSocketAddress(host,port),5000);SSLSocket s=(SSLSocket)c.getSocketFactory().createSocket(raw,host,port,true);s.setSoTimeout(10000);s.startHandshake();return s;}
  static KeyStore store()throws Exception{KeyStore k=KeyStore.getInstance("AndroidKeyStore");k.load(null);
    if(!k.containsAlias(ALIAS)){KeyPairGenerator g=KeyPairGenerator.getInstance("RSA","AndroidKeyStore");Calendar end=Calendar.getInstance();end.add(Calendar.YEAR,10);
      g.initialize(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_SIGN|KeyProperties.PURPOSE_DECRYPT|KeyProperties.PURPOSE_ENCRYPT).setKeySize(2048).setRandomizedEncryptionRequired(false).setCertificateSubject(new X500Principal("CN=finder")).setCertificateSerialNumber(BigInteger.valueOf(4922)).setCertificateNotAfter(end.getTime())
        .setDigests(KeyProperties.DIGEST_NONE,KeyProperties.DIGEST_SHA256,KeyProperties.DIGEST_SHA384,KeyProperties.DIGEST_SHA512).setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1,KeyProperties.SIGNATURE_PADDING_RSA_PSS).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE,KeyProperties.ENCRYPTION_PADDING_RSA_PKCS1).build());g.generateKeyPair();}
    return k;}
  static X509Certificate own()throws Exception{return(X509Certificate)store().getCertificate(ALIAS);}
  static KeyManager[] keys()throws Exception{final KeyStore k=store();final PrivateKey key=(PrivateKey)k.getKey(ALIAS,null);final X509Certificate cert=own();
    return new KeyManager[]{new X509ExtendedKeyManager(){public String chooseClientAlias(String[] t,Principal[] i,Socket s){return ALIAS;}public String[] getClientAliases(String t,Principal[] i){return new String[]{ALIAS};}
      public X509Certificate[] getCertificateChain(String a){return new X509Certificate[]{cert};}public PrivateKey getPrivateKey(String a){return key;}public String chooseServerAlias(String t,Principal[] i,Socket s){return null;}public String[] getServerAliases(String t,Principal[] i){return null;}}};}
}
