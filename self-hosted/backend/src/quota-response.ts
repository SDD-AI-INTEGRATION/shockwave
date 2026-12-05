import {ArgumentsHost,Catch,ExceptionFilter,HttpException} from '@nestjs/common';
import type {Response} from 'express';

export class QuotaExceeded extends HttpException {
  constructor(message:string,readonly retryAfter:number) { super(message,429); }
}

@Catch(QuotaExceeded)
export class QuotaResponse implements ExceptionFilter {
  catch(error:QuotaExceeded,host:ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().set('Retry-After',String(error.retryAfter))
      .status(429).json({statusCode:429,message:error.message});
  }
}
