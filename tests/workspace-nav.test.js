import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import {lmSections} from '../src/lm-routes.js';

test('Desktop and mobile menus expose all permitted pages and expand the current group',async()=>{
 const {window}=new JSDOM('<body/>');
 Object.assign(globalThis,{window,document:window.document,HTMLElement:window.HTMLElement,Node:window.Node});
 const {render,fireEvent,screen,cleanup}=await import('@testing-library/react');
 const out=new URL('../.qa/workspace-nav.mjs',import.meta.url);
 await build({entryPoints:['src/WorkspaceNav.jsx'],platform:'node',packages:'external',bundle:true,format:'esm',outfile:out.pathname});
 const {default:Menu}=await import(out.href);
 const button=name=>screen.getByRole('button',{name});
 for(const mobile of [false,true]){
  const clicked=[];
  const props={page:'ListCleaner',mobile,canManage:true,go:s=>clicked.push(s)};
  const {rerender}=render(React.createElement(Menu,props));
  assert.equal(button('Import').getAttribute('aria-expanded'),'true');
  assert.equal(button('ListCleaner').getAttribute('aria-current'),'page');
  assert.deepEqual(Array.from(document.getElementById(button('Import').getAttribute('aria-controls')).querySelectorAll('button'),b=>b.textContent),['Import records','ListCleaner','Lost & Found']);
  for(const s of ['Import records','ListCleaner','Lost & Found'])fireEvent.click(button(s));
  assert.deepEqual(clicked,['Import records','ListCleaner','Lost & Found']);
  assert.equal(button('Import').parentElement.nextElementSibling.querySelector('button'),button('Essentials'));
  fireEvent.click(button('Essentials'));
  assert.equal(button('Import').getAttribute('aria-expanded'),'false');
  assert.ok(button('Partners'));
  fireEvent.click(button('Communication'));
  assert.deepEqual(Array.from(document.getElementById(button('Communication').getAttribute('aria-controls')).querySelectorAll('button'),b=>b.textContent),['Inbox','Workflows','Campaigns','Templates','Settings']);
  const pages=Array.from(document.querySelectorAll('button:not(.nav-heading)'),b=>b.dataset.section);
  if(mobile)pages.push('Overview','Contacts');
  assert.ok(!pages.includes('Companies'));
  assert.deepEqual(pages.sort(),Object.keys(lmSections).filter(s=>!['Companies','Tasks'].includes(s)).sort());
  rerender(React.createElement(Menu,{...props,page:'Team',canManage:false}));
  assert.equal(button('Workspace').getAttribute('aria-expanded'),'true');
  assert.equal(screen.queryByText('Feature Requests'),null);
  cleanup();
 }
});
