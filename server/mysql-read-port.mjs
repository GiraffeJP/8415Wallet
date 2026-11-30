/** Minimal read-only MySQL client for the installed principal ledger. No npm
 * dependency: handshake v10 over node:net, mandatory TLS with CA pinning over
 * node:tls, caching_sha2_password / mysql_native_password, prepared SELECT only.
 * The password is supplied by the caller from the systemd credential file. */
import * as nodeNet from 'node:net';
import * as nodeTls from 'node:tls';
import {createHash,X509Certificate} from 'node:crypto';

const CLIENT_LONG_PASSWORD=0x1,CLIENT_LONG_FLAG=0x4,CLIENT_CONNECT_WITH_DB=0x8,
  CLIENT_PROTOCOL_41=0x200,CLIENT_SSL=0x800,CLIENT_TRANSACTIONS=0x2000,
  CLIENT_SECURE_CONNECTION=0x8000,CLIENT_MULTI_RESULTS=0x20000,
  CLIENT_PS_MULTI_RESULTS=0x40000,CLIENT_PLUGIN_AUTH=0x80000;
const CAPABILITIES=CLIENT_LONG_PASSWORD|CLIENT_LONG_FLAG|CLIENT_CONNECT_WITH_DB|CLIENT_PROTOCOL_41|
  CLIENT_SSL|CLIENT_TRANSACTIONS|CLIENT_SECURE_CONNECTION|CLIENT_MULTI_RESULTS|CLIENT_PS_MULTI_RESULTS|CLIENT_PLUGIN_AUTH;
const CHARSET_UTF8MB4=45;
const COM_QUIT=0x01,COM_STMT_PREPARE=0x16,COM_STMT_EXECUTE=0x17,COM_STMT_CLOSE=0x19;
const INTEGER_TYPES=new Set([0x01,0x02,0x03,0x08,0x09]);
const STRING_TYPES=new Set([0x00,0x0f,0xf6,0xf7,0xf8,0xfc,0xfd,0xfe]);
const fail=code=>{throw Error('MYSQL_READ_'+code);};
const check=(ok,code)=>{if(!ok)fail(code);};

/** Single read-only SELECT; parameters are always bound, never interpolated. */
export function assertReadOnlySelect(text) {
  check(typeof text==='string'&&text.length>0&&text.length<=4096,'STATEMENT');
  check(!text.includes(String.fromCharCode(0))&&!text.includes(String.fromCharCode(92)),'STATEMENT');
  const trimmed=text.trim();
  const body=trimmed.endsWith(';')?trimmed.slice(0,-1):trimmed;
  check(!body.includes(';')&&!body.includes('--')&&!body.includes('/*')&&!body.includes('#'),'STATEMENT');
  check(/^select/i.test(body),'STATEMENT');
  const next=body.charCodeAt(6);
  check(body.length===6||next===32||next===9||next===10||next===13||next===40,'STATEMENT');
  const normalized=body.toLowerCase().replace(/[\t\n\r]+/g,' ');
  check(!/into[ ]+(outfile|dumpfile)/.test(normalized)&&!/for[ ]+update/.test(normalized)&&
    !/lock[ ]+in[ ]+share[ ]+mode/.test(normalized),'STATEMENT');
  return body;
}

function readLength(bytes,offset) {
  const first=bytes[offset];
  if(first===undefined)fail('TRUNCATED');
  if(first<0xfb)return {value:first,next:offset+1};
  if(first===0xfc){check(offset+3<=bytes.length,'TRUNCATED');return {value:bytes.readUInt16LE(offset+1),next:offset+3};}
  if(first===0xfd){check(offset+4<=bytes.length,'TRUNCATED');return {value:bytes.readUIntLE(offset+1,3),next:offset+4};}
  if(first===0xfe){check(offset+9<=bytes.length,'TRUNCATED');const v=bytes.readBigUInt64LE(offset+1);
    check(v<=BigInt(Number.MAX_SAFE_INTEGER),'LENGTH');return {value:Number(v),next:offset+9};}
  fail('TRUNCATED');
}
function readLengthString(bytes,offset) {
  const l=readLength(bytes,offset);
  check(l.next+l.value<=bytes.length,'TRUNCATED');
  return {value:bytes.toString('utf8',l.next,l.next+l.value),next:l.next+l.value};
}
function encodeLength(n) {
  if(n<0xfb)return Buffer.from([n]);
  if(n<=0xffff){const b=Buffer.alloc(3);b[0]=0xfc;b.writeUInt16LE(n,1);return b;}
  const b=Buffer.alloc(4);b[0]=0xfd;b.writeUIntLE(n,1,3);return b;
}
function encodeLengthString(value){const b=Buffer.from(value,'utf8');return Buffer.concat([encodeLength(b.length),b]);}
function scalar(column,text) {
  if(!INTEGER_TYPES.has(column.type))return text;
  check(/^-?(0|[1-9][0-9]{0,15})$/.test(text),'COLUMN');
  const n=Number(text);check(Number.isSafeInteger(n),'COLUMN');return n;
}
function parseColumn(packet) {
  let o=0;
  for(let i=0;i<4;i++){o=readLengthString(packet,o).next;}
  const name=readLengthString(packet,o);o=name.next;
  o=readLengthString(packet,o).next;
  const fixed=readLength(packet,o);o=fixed.next;
  check(fixed.value>=12&&o+12<=packet.length,'COLUMN');
  check(name.value.length>0&&name.value.length<=64,'COLUMN');
  return {name:name.value,type:packet[o+6]};
}
/** Text protocol row decoding (COM_QUERY result sets). */
export function decodeMysqlTextRow(packet,columns) {
  const values={};let o=0;
  for(const column of columns){
    if(packet[o]===0xfb){values[column.name]=null;o+=1;continue;}
    const s=readLengthString(packet,o);o=s.next;values[column.name]=scalar(column,s.value);
  }
  check(o===packet.length,'ROW');
  return values;
}
/** Binary protocol row decoding (prepared statement result sets). */
export function decodeMysqlBinaryRow(packet,columns) {
  check(packet[0]===0x00,'ROW');
  const bitmapLength=Math.floor((columns.length+7+2)/8);
  check(packet.length>=1+bitmapLength,'ROW');
  let o=1+bitmapLength;const values={};
  for(let index=0;index<columns.length;index++){
    const column=columns[index],bit=index+2;
    if(packet[1+(bit>>3)]&(1<<(bit&7))){values[column.name]=null;continue;}
    if(column.type===0x01){check(o+1<=packet.length,'ROW');values[column.name]=packet.readInt8(o);o+=1;continue;}
    if(column.type===0x02){check(o+2<=packet.length,'ROW');values[column.name]=packet.readInt16LE(o);o+=2;continue;}
    if(column.type===0x09){check(o+3<=packet.length,'ROW');values[column.name]=packet.readIntLE(o,3);o+=3;continue;}
    if(column.type===0x03){check(o+4<=packet.length,'ROW');values[column.name]=packet.readInt32LE(o);o+=4;continue;}
    if(column.type===0x08){check(o+8<=packet.length,'ROW');const v=packet.readBigInt64LE(o);
      check(v>=BigInt(Number.MIN_SAFE_INTEGER)&&v<=BigInt(Number.MAX_SAFE_INTEGER),'ROW');values[column.name]=Number(v);o+=8;continue;}
    check(STRING_TYPES.has(column.type),'COLUMN_TYPE');
    const s=readLengthString(packet,o);o=s.next;values[column.name]=s.value;
  }
  check(o===packet.length,'ROW');
  return values;
}

function openChannel(socket,limits,initialSequence) {
  let buffer=Buffer.alloc(0),received=0,lastSequence=initialSequence,failure=null,notify=null;
  const wake=()=>{const n=notify;notify=null;if(n)n();};
  const onData=chunk=>{received+=chunk.length;
    if(received>limits.maxResponseBytes)failure=failure??Error('MYSQL_READ_RESPONSE_LIMIT');
    else buffer=Buffer.concat([buffer,chunk]);
    wake();};
  const onError=()=>{failure=failure??Error('MYSQL_READ_SOCKET');wake();};
  const onClose=()=>{failure=failure??Error('MYSQL_READ_CLOSED');wake();};
  socket.on('data',onData);socket.on('error',onError);socket.on('close',onClose);
  return {
    async read(){
      for(;;){
        if(failure)throw failure;
        if(buffer.length>=4){
          const length=buffer.readUIntLE(0,3);
          if(length>limits.maxPacketBytes)throw Error('MYSQL_READ_PACKET_LIMIT');
          if(buffer.length>=4+length){
            const sequence=buffer[3];
            if(sequence!==((lastSequence+1)&0xff))throw Error('MYSQL_READ_SEQUENCE');
            lastSequence=sequence;
            const payload=buffer.subarray(4,4+length);buffer=buffer.subarray(4+length);
            return payload;
          }
        }
        await new Promise(resolve=>{notify=resolve;});
      }
    },
    write(payload,sequence=null){
      if(failure)throw failure;
      if(payload.length>limits.maxPacketBytes)throw Error('MYSQL_READ_PACKET_LIMIT');
      const next=sequence===null?(lastSequence+1)&0xff:sequence;
      const header=Buffer.alloc(4);header.writeUIntLE(payload.length,0,3);header[3]=next;lastSequence=next;
      socket.write(Buffer.concat([header,payload]));
    },
    detach(){
      socket.removeListener('data',onData);socket.removeListener('error',onError);socket.removeListener('close',onClose);
      const rest=buffer;buffer=Buffer.alloc(0);return rest;
    }
  };
}

function parseHandshake(packet) {
  check(packet[0]===10,'HANDSHAKE');
  let i=1;while(i<packet.length&&packet[i]!==0)i+=1;
  check(packet[i]===0,'HANDSHAKE');i+=1;
  check(i+4+8+1+2<=packet.length,'HANDSHAKE');
  i+=4;
  const first=packet.subarray(i,i+8);i+=8;
  i+=1;
  const lower=packet.readUInt16LE(i);i+=2;
  let upper=0,dataLength=0,plugin='mysql_native_password',second=Buffer.alloc(0);
  if(i<packet.length){
    check(i+1+2+2+1+10<=packet.length,'HANDSHAKE');
    i+=1;i+=2;
    upper=packet.readUInt16LE(i);i+=2;
    dataLength=packet[i];i+=1;i+=10;
    const take=Math.max(13,dataLength-8);
    check(i+take<=packet.length,'HANDSHAKE');
    second=packet.subarray(i,i+take);i+=take;
    if(i<packet.length){let j=i;while(j<packet.length&&packet[j]!==0)j+=1;plugin=packet.toString('utf8',i,j);}
  }
  const capabilities=lower|(upper<<16);
  check((capabilities&CLIENT_PROTOCOL_41)!==0,'HANDSHAKE');
  let scramble=Buffer.concat([first,second]);
  if(scramble[scramble.length-1]===0)scramble=scramble.subarray(0,scramble.length-1);
  check(scramble.length>=20,'HANDSHAKE');
  return {capabilities,plugin,scramble:scramble.subarray(0,20)};
}

function authResponse(plugin,password,scramble) {
  if(plugin==='mysql_native_password'){
    const a=createHash('sha1').update(password).digest();
    const b=createHash('sha1').update(a).digest();
    const c=createHash('sha1').update(Buffer.concat([scramble,b])).digest();
    return Buffer.from(a.map((x,i)=>x^c[i]));
  }
  check(plugin==='caching_sha2_password','AUTH_PLUGIN');
  const a=createHash('sha256').update(password).digest();
  const b=createHash('sha256').update(a).digest();
  const c=createHash('sha256').update(Buffer.concat([b,scramble])).digest();
  return Buffer.from(a.map((x,i)=>x^c[i]));
}

/** A DNS name usable for SNI. It is never a trust anchor: the managed MySQL
 * certificate is issued by an auto-generated self-signed CA whose CN is not a
 * host name and which carries no SAN for our SSH-tunnel alias. */
const DNS_HOST=/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

/** Explicit trust for this private, pinned endpoint. The public root store and
 * the host name are deliberately not used; the pinned CA is the identity. The
 * presented chain must contain the pinned CA, that CA must be a currently valid
 * CA certificate, and the leaf must be currently valid and verify against the
 * pinned key directly or through intermediates that each verify against the
 * next issuer. `refuse` throws the caller's coded error. */
function verifyPinnedChain(secure,expected,now,refuse) {
  const ok=(value,code)=>{if(!value)refuse(code);};
  ok(secure&&typeof secure.getPeerCertificate==='function','TLS');
  if(typeof secure.getProtocol==='function')
    ok(secure.getProtocol()==='TLSv1.2'||secure.getProtocol()==='TLSv1.3','TLS');
  const presented=secure.getPeerCertificate(true);
  ok(presented&&Buffer.isBuffer(presented.raw)&&presented.raw.length>0,'TLS_PIN');
  const chain=[],seen=new Set();
  let entry=presented;
  while(entry&&Buffer.isBuffer(entry.raw)&&entry.raw.length>0){
    const fingerprint=createHash('sha256').update(entry.raw).digest('hex');
    if(seen.has(fingerprint))break;
    seen.add(fingerprint);chain.push(entry);
    if(entry.issuerCertificate===entry)break;
    entry=entry.issuerCertificate;
  }
  ok(chain.length>0&&chain.length<=16,'TLS_PIN');
  const at=now();
  ok(Number.isFinite(at),'TLS');
  let certificates;
  try{certificates=chain.map(item=>new X509Certificate(item.raw));}catch{refuse('TLS_PIN');}
  const digests=certificates.map(cert=>createHash('sha256').update(cert.raw).digest('hex'));
  const pinnedIndex=digests.indexOf(expected);
  ok(pinnedIndex>=0,'TLS_PIN');
  const valid=cert=>{const from=Date.parse(cert.validFrom),to=Date.parse(cert.validTo);
    return Number.isFinite(from)&&Number.isFinite(to)&&from<=at&&at<=to;};
  const verifies=(subject,issuer)=>{try{return subject.verify(issuer.publicKey)===true;}catch{return false;}};
  ok(certificates[pinnedIndex].ca===true,'TLS_PIN');
  ok(valid(certificates[pinnedIndex]),'TLS_PIN');
  ok(valid(certificates[0]),'TLS_PIN');
  for(let index=0;index<pinnedIndex;index++){
    ok(certificates[index+1].ca===true&&valid(certificates[index+1]),'TLS_PIN');
    ok(verifies(certificates[index],certificates[index+1]),'TLS_PIN');
  }
  // A self-signed leaf that IS the pinned certificate is acceptable only when it
  // verifies against its own key.
  if(pinnedIndex===0)ok(verifies(certificates[0],certificates[0]),'TLS_PIN');
}

function verifyCaPin(secure,expected,now=Date.now) {
  verifyPinnedChain(secure,expected,now,fail);
}

/** Shared TLS upgrade for both ports. rejectUnauthorized:false is used ONLY
 * together with verifyPinnedChain, which runs on secureConnect before any
 * credential byte is written; a failure destroys the socket. */
async function connectPinnedTls({socket,host,tlsCaSha256,tls=nodeTls,now=Date.now,errorPrefix='MYSQL_READ_'}) {
  const refuse=code=>{throw Error(errorPrefix+code);};
  const options={socket,rejectUnauthorized:false,minVersion:'TLSv1.2'};
  if(typeof host==='string'&&DNS_HOST.test(host)&&nodeNet.isIP(host)===0)options.servername=host;
  return await new Promise((resolve,reject)=>{
    let settled=false;
    const upgraded=tls.connect(options);
    const finish=error=>{
      if(settled)return;
      settled=true;
      if(error){try{upgraded.destroy();}catch{}reject(error);return;}
      resolve(upgraded);
    };
    upgraded.once('secureConnect',()=>{
      try{verifyPinnedChain(upgraded,tlsCaSha256,now,refuse);}
      catch(error){finish(error);return;}
      finish(null);
    });
    upgraded.once('error',()=>finish(Error(errorPrefix+'TLS')));
  });
}

async function expectEof(channel) {
  const packet=await channel.read();
  check(packet[0]===0xfe&&packet.length<9,'PROTOCOL');
}

async function authenticate(channel,handshake,policy,password,maxPacketBytes) {
  let plugin=handshake.plugin,scramble=handshake.scramble;
  check(plugin==='caching_sha2_password'||plugin==='mysql_native_password','AUTH_PLUGIN');
  const head=Buffer.alloc(32);
  head.writeUInt32LE(CAPABILITIES,0);head.writeUInt32LE(maxPacketBytes,4);head[8]=CHARSET_UTF8MB4;
  const response=authResponse(plugin,password,scramble);
  check(response.length<=255,'AUTH');
  channel.write(Buffer.concat([head,Buffer.from(policy.user,'utf8'),Buffer.from([0]),
    Buffer.from([response.length]),response,Buffer.from(policy.database,'utf8'),Buffer.from([0]),
    Buffer.from(plugin,'utf8'),Buffer.from([0])]),2);
  for(let round=0;round<8;round++){
    const packet=await channel.read();
    if(packet[0]===0x00)return;
    if(packet[0]===0xff)fail('AUTH');
    if(packet[0]===0xfe){
      let i=1;while(i<packet.length&&packet[i]!==0)i+=1;
      plugin=packet.toString('utf8',1,i);
      check(plugin==='caching_sha2_password'||plugin==='mysql_native_password','AUTH_PLUGIN');
      let data=packet.subarray(i+1);
      if(data[data.length-1]===0)data=data.subarray(0,data.length-1);
      check(data.length>=20,'AUTH');
      scramble=data.subarray(0,20);
      channel.write(authResponse(plugin,password,scramble));
      continue;
    }
    if(packet[0]===0x01){
      check(plugin==='caching_sha2_password','AUTH_PLUGIN');
      if(packet[1]===3)continue;
      // Full authentication is only permitted because TLS is already established.
      if(packet[1]===4){channel.write(Buffer.concat([password,Buffer.from([0])]));continue;}
      fail('AUTH');
    }
    fail('AUTH');
  }
  fail('AUTH_ROUNDS');
}

export function createMysqlReadPort({policy,password,connectDestination,net=nodeNet,tls=nodeTls,now=Date.now,connectTimeoutMs=5000,
  queryTimeoutMs=8000,maxPacketBytes=1048576,maxResponseBytes=4194304,maxRows=8192,maxColumns=64}) {
  check(policy&&typeof policy==='object'&&typeof policy.host==='string'&&policy.host.length>0&&policy.host.length<=253&&
    Number.isSafeInteger(policy.port)&&policy.port>0&&policy.port<=65535&&
    typeof policy.database==='string'&&/^[A-Za-z0-9_]{1,64}$/.test(policy.database)&&
    typeof policy.user==='string'&&/^[A-Za-z0-9_]{1,64}$/.test(policy.user)&&
    typeof policy.tlsCaSha256==='string'&&/^[a-f0-9]{64}$/.test(policy.tlsCaSha256),'CONFIG');
  check(Buffer.isBuffer(password)&&password.length>0&&password.length<=256,'CREDENTIAL');
  check(net&&typeof net.connect==='function'&&tls&&typeof tls.connect==='function','CONFIG');
  let destination=null;
  if(connectDestination!==undefined){
    check(connectDestination!==null&&typeof connectDestination==='object'&&!Array.isArray(connectDestination),'CONFIG');
    const proto=Object.getPrototypeOf(connectDestination);
    check(proto===Object.prototype||proto===null,'CONFIG');
    check(Reflect.ownKeys(connectDestination).length===2&&Object.hasOwn(connectDestination,'host')&&Object.hasOwn(connectDestination,'port'),'CONFIG');
    const fields=Object.getOwnPropertyDescriptors(connectDestination);
    check(Object.hasOwn(fields.host,'value')&&Object.hasOwn(fields.port,'value'),'CONFIG');
    const host=fields.host.value,port=fields.port.value;
    check(host==='127.0.0.1'&&Number.isSafeInteger(port)&&port>0&&port<=65535,'CONFIG');
    destination=Object.freeze({host,port});
  }
  for(const value of [connectTimeoutMs,queryTimeoutMs,maxPacketBytes,maxResponseBytes,maxRows,maxColumns])
    check(Number.isSafeInteger(value)&&value>0&&value<=67108864,'CONFIG');
  const limits={maxPacketBytes,maxResponseBytes};
  return Object.freeze({async query(text,params=[]) {
    const statement=assertReadOnlySelect(text);
    check(Array.isArray(params)&&params.length<=64&&params.every(p=>typeof p==='string'&&Buffer.byteLength(p)<=1024),'PARAMETERS');
    const values=[...params];
    let socket=null,secure=null,channel=null,timer=null,rejectDeadline=null;
    const destroy=()=>{try{(secure??socket)?.destroy();}catch{}};
    const deadline=new Promise((_,reject)=>{rejectDeadline=reject;});
    const arm=(ms,code)=>{clearTimeout(timer);timer=setTimeout(()=>{destroy();rejectDeadline(Error('MYSQL_READ_'+code));},ms);};
    const attempt=async()=>{
      socket=net.connect(destination??{host:policy.host,port:policy.port});
      socket.setNoDelay?.(true);
      channel=openChannel(socket,limits,-1);
      const handshake=parseHandshake(await channel.read());
      check((handshake.capabilities&CLIENT_SSL)!==0,'TLS_REQUIRED');
      const request=Buffer.alloc(32);
      request.writeUInt32LE(CAPABILITIES,0);request.writeUInt32LE(maxPacketBytes,4);request[8]=CHARSET_UTF8MB4;
      channel.write(request,1);
      check(channel.detach().length===0,'TLS_STATE');
      // Pinned-CA trust only; no public root store, no host-name identity. The
      // chain is verified before authenticate() can write a credential byte.
      secure=await connectPinnedTls({socket,host:policy.host,tlsCaSha256:policy.tlsCaSha256,tls,now,errorPrefix:'MYSQL_READ_'});
      channel=openChannel(secure,limits,1);
      await authenticate(channel,handshake,policy,password,maxPacketBytes);
      arm(queryTimeoutMs,'TIMEOUT');
      channel.write(Buffer.concat([Buffer.from([COM_STMT_PREPARE]),Buffer.from(statement,'utf8')]),0);
      const prepare=await channel.read();
      if(prepare[0]===0xff)fail('STATEMENT');
      check(prepare[0]===0x00&&prepare.length>=12,'PREPARE');
      const statementId=prepare.readUInt32LE(1),columnCount=prepare.readUInt16LE(5),parameterCount=prepare.readUInt16LE(7);
      check(parameterCount===values.length,'PARAMETERS');
      check(columnCount<=maxColumns,'COLUMNS');
      if(parameterCount>0){for(let i=0;i<parameterCount;i++)await channel.read();await expectEof(channel);}
      if(columnCount>0){for(let i=0;i<columnCount;i++)parseColumn(await channel.read());await expectEof(channel);}
      const head=Buffer.alloc(10);
      head[0]=COM_STMT_EXECUTE;head.writeUInt32LE(statementId,1);head[5]=0;head.writeUInt32LE(1,6);
      const parts=[head];
      if(parameterCount>0){
        parts.push(Buffer.alloc(Math.floor((parameterCount+7)/8)),Buffer.from([1]));
        const types=Buffer.alloc(parameterCount*2);
        for(let i=0;i<parameterCount;i++){types[i*2]=0x0f;types[i*2+1]=0;}
        parts.push(types);
        for(const value of values)parts.push(encodeLengthString(value));
      }
      channel.write(Buffer.concat(parts),0);
      const first=await channel.read();
      if(first[0]===0xff)fail('STATEMENT');
      if(columnCount===0){check(first[0]===0x00,'RESULT');return [];}
      const count=readLength(first,0);
      check(count.value===columnCount&&count.next===first.length,'RESULT');
      const columns=[];
      for(let i=0;i<columnCount;i++)columns.push(parseColumn(await channel.read()));
      check(new Set(columns.map(c=>c.name)).size===columns.length,'COLUMNS');
      await expectEof(channel);
      const rows=[];
      for(;;){
        const packet=await channel.read();
        if(packet[0]===0xff)fail('STATEMENT');
        if(packet[0]===0xfe&&packet.length<9)break;
        check(rows.length<maxRows,'ROWS');
        rows.push(decodeMysqlBinaryRow(packet,columns));
      }
      const close=Buffer.alloc(5);close[0]=COM_STMT_CLOSE;close.writeUInt32LE(statementId,1);
      channel.write(close,0);
      return rows;
    };
    arm(connectTimeoutMs,'CONNECT_TIMEOUT');
    const work=attempt();work.catch(()=>{});
    try{ return await Promise.race([work,deadline]); }
    finally{
      clearTimeout(timer);
      try{channel?.write(Buffer.from([COM_QUIT]),0);}catch{}
      destroy();
    }
  }});
}

/** Protocol internals shared with the OUT-OF-RUNTIME ledger write port under
 * deploy/ledger. Exporting them adds no write capability here: every statement
 * issued by this read port still passes assertReadOnlySelect. The auth runtime
 * never imports the write port. */
export const mysqlProtocolInternals = Object.freeze({
  CAPABILITIES,CHARSET_UTF8MB4,COM_QUIT,COM_STMT_PREPARE,COM_STMT_EXECUTE,COM_STMT_CLOSE,
  openChannel,parseHandshake,authenticate,verifyCaPin,verifyPinnedChain,connectPinnedTls,expectEof,encodeLengthString
});
