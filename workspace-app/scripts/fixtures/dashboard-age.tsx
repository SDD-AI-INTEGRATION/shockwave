import React from 'react';
import {createRoot} from 'react-dom/client';
import {PortfolioSnapshot} from '../../apps/web/src/portfolio-snapshot';
import '../../apps/web/src/styles.css';
const role=new URLSearchParams(location.search).get('role');
createRoot(document.getElementById('root')!).render(<PortfolioSnapshot showDashboard adminDashboard workspaceAdmin={role==='admin'} financeAccess={role==='admin'||role==='staff'} fullFinanceAccess={role==='admin'} globalTargetAccess={role==='admin'} dashboardTargetAccess={role==='admin'||role==='staff'} userId={'qa-'+role} weeklyReports projects={[]} workflowProjects={[{id:'qa-1'} as any]} creationVersion={0} previousProjectIds={[]} canImport={false} importFile={null} closeImport={()=>{}} canOpenOperational={()=>false} openOperational={()=>{}} downloadTarget={null} reloadProjects={async()=>{}} onDashboardScope={()=>{}}/>);