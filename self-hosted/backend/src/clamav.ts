import {connect} from 'node:net';
import {ServiceUnavailableException} from '@nestjs/common';

export const scanEnabled=()=>process.env.CLAMAV_ENABLED === undefined
  ? process.env.NODE_ENV==='production' : process.env.CLAMAV_ENABLED !== 'false';

export function clamd(command:'PING'|'INSTREAM', data?:Buffer):Promise<'clean'|'infected'> {
  return new Promise((resolve,reject)=>{
    const socket=connect(Number(process.env.CLAMAV_PORT || 3310),process.env.CLAMAV_HOST || 'clamav');
    const unavailable=()=>{socket.destroy();reject(new ServiceUnavailableException('Pemindai dokumen belum siap. Coba unggah kembali nanti.'));};
    const timer=setTimeout(unavailable,30000);
    socket.on('close',()=>clearTimeout(timer));
    socket.on('error',unavailable);
    let reply='';
    socket.on('connect',()=>{
      socket.write('z'+command+'\0');
      if(data){
        const length=Buffer.alloc(4);
        length.writeUInt32BE(data.length);
        socket.write(length);
        socket.write(data);
        socket.write(Buffer.alloc(4));
      }
    });
    socket.on('data',chunk=>{
      reply+=chunk.toString();
      if(reply.length>2048)return unavailable();
      if(!reply.includes('\0'))return;
      if(reply==='PONG\0' && command==='PING' || reply==='stream: OK\0' && command==='INSTREAM')resolve('clean');
      else if(command==='INSTREAM' && /^stream: [^\r\n\0]+ FOUND\x00$/.test(reply))resolve('infected');
      else return unavailable();
      socket.destroy();
    });
    socket.on('end',()=>{if(!reply.includes('\0'))unavailable();});
  });
}
