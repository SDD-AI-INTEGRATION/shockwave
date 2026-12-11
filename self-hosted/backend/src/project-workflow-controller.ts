import {Controller,Get,Inject,Req} from '@nestjs/common';
import type {Request} from 'express';
import type {Pool} from 'pg';
import {currentUser} from './access.js';
import {workflowScope} from './project-workflow.js';

@Controller('api/project-workflow-scope')
export class ProjectWorkflowController{
  constructor(@Inject('DB') private readonly db:Pool){}
  @Get() async scope(@Req() req:Request){return workflowScope(this.db,await currentUser(this.db,req));}
}
