package cloud.temestudo.finder.prototype4922;
import java.io.*;import java.util.*;
/** Just enough protobuf for both protocols: varints and length-delimited fields. */
final class Wire {
  final ByteArrayOutputStream out=new ByteArrayOutputStream();
  static void varint(OutputStream o,long v)throws IOException{while((v&~0x7fL)!=0){o.write((int)(v&0x7f|0x80));v>>>=7;}o.write((int)v);}
  static long varint(InputStream i)throws IOException{long v=0;for(int s=0;s<64;s+=7){int b=i.read();if(b<0)throw new EOFException();v|=(long)(b&0x7f)<<s;if(b<128)return v;}throw new IOException("varint");}
  Wire num(int f,long v)throws IOException{varint(out,f<<3);varint(out,v);return this;}
  Wire bytes(int f,byte[] v)throws IOException{varint(out,f<<3|2);varint(out,v.length);out.write(v);return this;}
  Wire text(int f,String v)throws IOException{return bytes(f,v.getBytes("UTF-8"));}
  Wire msg(int f,Wire v)throws IOException{return bytes(f,v.done());}
  byte[] done(){return out.toByteArray();}
  /** Last value of each field: Long or byte[]. */
  static Map<Integer,Object> read(byte[] b)throws IOException{Map<Integer,Object> m=new TreeMap<>();InputStream i=new ByteArrayInputStream(b);
    while(i.available()>0){long k=varint(i);int f=(int)(k>>>3);switch((int)(k&7)){case 0:m.put(f,varint(i));break;case 2:m.put(f,take(i,(int)varint(i)));break;case 5:take(i,4);break;case 1:take(i,8);break;default:throw new IOException("wire");}}return m;}
  static byte[] take(InputStream i,int n)throws IOException{if(n<0||n>1<<20)throw new IOException("size");byte[] b=new byte[n];new DataInputStream(i).readFully(b);return b;}
}
