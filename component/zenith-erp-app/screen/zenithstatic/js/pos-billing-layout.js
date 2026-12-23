/* POS presentation preferences. Original forms, handlers and payment gates stay in place. */
(function (global) {
    'use strict';
    if (global.PosBillingLayout) { global.PosBillingLayout.bootEditor(); global.PosBillingLayout.bootTerminal(); return; }
    var runtime = null;
    function defaults(spec) {
        return {version:1,size:'comfortable',showHints:true,buttons:spec.buttons.map(function (b) {
            return {id:b.id,position:b.position,visible:true,shortcut:b.shortcut};
        })};
    }
    function positions(spec, id) {
        var b = spec.buttons.find(function (item) { return item.id === id; });
        return b.group === 'toolbar' ? ['toolbar-start','toolbar-end'] : b.group === 'payments' ? ['payments-start','payments-end'] : ['cart'];
    }
    function validate(spec, value) {
        if (!value || value.version !== 1 || !['comfortable','compact'].includes(value.size) || typeof value.showHints !== 'boolean' ||
            !Array.isArray(value.buttons) || value.buttons.length !== spec.buttons.length) return 'Reload the complete billing layout.';
        var ids = new Set(), keys = new Set();
        for (var i=0;i<value.buttons.length;i++) {
            var b=value.buttons[i], definition=spec.buttons.find(function (d) { return d.id === b?.id; });
            if (!definition || ids.has(b.id) || typeof b.visible !== 'boolean' || !positions(spec,b.id).includes(b.position) || !spec.shortcuts.includes(b.shortcut)) return 'Choose a valid position and shortcut for every button.';
            ids.add(b.id);
            if (b.shortcut && keys.has(b.shortcut)) return 'Shortcut '+b.shortcut+' is used more than once.';
            if (b.shortcut) keys.add(b.shortcut);
        }
        if (!value.buttons.some(function (b) { return b.visible && ['cash','card','upi','credit','split'].includes(b.id); })) return 'Keep at least one payment button visible.';
        return '';
    }
    function normalize(spec, value) {
        if (validate(spec,value)) return defaults(spec);
        return {version:1,size:value.size,showHints:value.showHints,buttons:value.buttons.map(function(b){
            return {id:b.id,position:b.position,visible:b.visible,shortcut:b.shortcut};
        })};
    }
    function clone(value) { return JSON.parse(JSON.stringify(value)); }
    function parse(value) { try { return JSON.parse(value || '{}'); } catch (_) { return {}; } }
    function move(value, id, delta) {
        var index=value.buttons.findIndex(function(b){return b.id===id;}), current=value.buttons[index];
        var peers=value.buttons.filter(function(b){return b.position===current.position;});
        var other=peers[peers.indexOf(current)+delta];
        if (!other) return;
        var target=value.buttons.indexOf(other); value.buttons[index]=other;value.buttons[target]=current;
    }
    function element(tag, text, className) {
        var node=document.createElement(tag); if(text!=null)node.textContent=text;if(className)node.className=className;return node;
    }
    function channel(org, receive) {
        if (!global.BroadcastChannel || !org) return null;
        var c=new BroadcastChannel('zenith-pos-layout-'+org); if(receive)c.onmessage=function(e){receive(e.data);};return c;
    }
    function bootEditor() {
        if (typeof document==='undefined') return;
        var editor=document.getElementById('pos-layout-editor');
        if (!editor || editor.dataset.layoutBound) return;
        editor.dataset.layoutBound='1';
        var spec=parse(editor.dataset.posLayoutSpec);if(!spec.buttons)return;
        var initial=normalize(spec,parse(editor.dataset.posLayoutConfig)), draft=clone(initial);
        var canEdit=editor.dataset.canEdit==='true', saving=false, dragged=null;
        var list=editor.querySelector('#pbl-button-list'), preview=editor.querySelector('#pbl-preview');
        var size=editor.querySelector('#pbl-size'), hints=editor.querySelector('#pbl-hints');
        var save=editor.querySelector('#pbl-save'), reset=editor.querySelector('#pbl-reset'), notice=editor.querySelector('.pbl-notice');
        var broadcast=channel(editor.dataset.organization);
        function message(text, error) { notice.textContent=text;notice.classList.toggle('is-error',!!error); }
        function state() {
            var error=validate(spec,draft), dirty=JSON.stringify(draft)!==JSON.stringify(initial);
            editor.querySelector('#pbl-state').textContent=error || (dirty?'Unsaved changes':'Saved layout');
            editor.querySelector('#pbl-state').classList.toggle('is-error',!!error);
            editor.querySelectorAll('input,select,button').forEach(function(control){control.disabled=!canEdit||saving;});
            save.disabled=!canEdit||saving||!!error||!dirty;save.textContent=saving?'Saving…':'Save layout';
            size.value=draft.size;hints.checked=draft.showHints;
        }
        function drawPreview() {
            preview.replaceChildren();preview.dataset.size=draft.size;
            Object.keys(spec.positions).forEach(function(position){
                var zone=element('section',null,'pbl-zone');zone.dataset.position=position;
                zone.appendChild(element('h3',spec.positions[position]));
                var controls=element('div',null,'pbl-preview-buttons');
                draft.buttons.filter(function(b){return b.position===position&&b.visible;}).forEach(function(b){
                    var def=spec.buttons.find(function(d){return d.id===b.id;}), button=element('button',def.label,'pbl-preview-button');
                    button.type='button';button.dataset.id=b.id;button.draggable=canEdit;button.disabled=!canEdit||saving;
                    if(draft.showHints&&b.shortcut)button.appendChild(element('kbd',b.shortcut));
                    controls.appendChild(button);
                });
                if(!controls.children.length)controls.appendChild(element('span','Drop buttons here','pbl-empty'));
                zone.appendChild(controls);preview.appendChild(zone);
            });
        }
        function drawList(focusId) {
            list.replaceChildren();
            ['toolbar','payments','cart'].forEach(function(group){
                var section=element('section',null,'pbl-group');section.appendChild(element('h2',group==='toolbar'?'Toolbar':group==='payments'?'Payment buttons':'Cart controls'));
                draft.buttons.filter(function(b){return spec.buttons.find(function(d){return d.id===b.id;}).group===group;}).forEach(function(b){
                    var def=spec.buttons.find(function(d){return d.id===b.id;}), row=element('div',null,'pbl-row');row.dataset.id=b.id;
                    var check=element('input');check.type='checkbox';check.checked=b.visible;check.dataset.field='visible';check.id='pbl-'+b.id+'-visible';
                    var label=element('label',def.label,'pbl-visible');label.htmlFor=check.id;label.prepend(check);row.appendChild(label);
                    [['position','Position',positions(spec,b.id)],['shortcut','Shortcut',spec.shortcuts]].forEach(function(field){
                        var holder=element('label',field[1]), select=element('select');select.dataset.field=field[0];
                        select.setAttribute('aria-label',def.label+' '+field[1].toLowerCase());
                        field[2].forEach(function(v){var option=element('option',field[0]==='position'?spec.positions[v]:v||'None');option.value=v;select.appendChild(option);});
                        select.value=b[field[0]];holder.appendChild(select);row.appendChild(holder);
                    });
                    var order=element('div',null,'pbl-order');
                    [-1,1].forEach(function(delta){var button=element('button',delta<0?'↑':'↓','pbl-button');button.type='button';button.dataset.move=String(delta);button.setAttribute('aria-label','Move '+def.label+(delta<0?' up':' down'));order.appendChild(button);});
                    row.appendChild(order);section.appendChild(row);
                });list.appendChild(section);
            });
            if(focusId){var row=list.querySelector('[data-id="'+focusId+'"]');row.tabIndex=-1;row.focus();}
        }
        function refresh(redraw,focusId){if(redraw)drawList(focusId);drawPreview();state();}
        list.addEventListener('change',function(event){
            var row=event.target.closest('.pbl-row');if(!row||!canEdit||saving)return;
            var b=draft.buttons.find(function(item){return item.id===row.dataset.id;});
            b[event.target.dataset.field]=event.target.type==='checkbox'?event.target.checked:event.target.value;
            message('');refresh(false);
        });
        list.addEventListener('click',function(event){var button=event.target.closest('[data-move]');if(!button||!canEdit||saving)return;
            var id=button.closest('.pbl-row').dataset.id;move(draft,id,Number(button.dataset.move));refresh(true,id);
        });
        preview.addEventListener('dragstart',function(event){var button=event.target.closest('[data-id]');if(!button||!canEdit||saving)return;
            dragged=button.dataset.id;event.dataTransfer.setData('text/plain',dragged);event.dataTransfer.effectAllowed='move';
        });
        preview.addEventListener('dragover',function(event){if(dragged&&canEdit&&!saving)event.preventDefault();});
        preview.addEventListener('dragend',function(){dragged=null;});
        preview.addEventListener('drop',function(event){
            event.preventDefault();var zone=event.target.closest('[data-position]');if(!zone||!dragged||!canEdit||saving)return;
            var id=dragged;dragged=null;if(!positions(spec,id).includes(zone.dataset.position)){message('Keep toolbar buttons in the toolbar and payment buttons in the payment bar.',true);return;}
            var current=draft.buttons.find(function(b){return b.id===id;}), target=event.target.closest('[data-id]');
            if(target&&target.dataset.id===id)return;
            current.position=zone.dataset.position;draft.buttons=draft.buttons.filter(function(b){return b.id!==id;});
            var index=target?draft.buttons.findIndex(function(b){return b.id===target.dataset.id;}):-1;
            if(index<0){var peers=draft.buttons.map(function(b,i){return b.position===current.position?i:-1;}).filter(function(i){return i>=0;});index=peers.length?peers[peers.length-1]+1:draft.buttons.length;}
            draft.buttons.splice(index,0,current);message('');refresh(true,id);
        });
        size.addEventListener('change',function(){draft.size=size.value;refresh(false);});
        hints.addEventListener('change',function(){draft.showHints=hints.checked;refresh(false);});
        reset.addEventListener('click',function(){if(!canEdit||saving)return;draft=defaults(spec);message(JSON.stringify(draft)===JSON.stringify(initial)?'Default layout is already active.':'Default layout ready. Save layout to apply it.');refresh(true);});
        save.addEventListener('click',async function(){
            if(!canEdit||saving||validate(spec,draft))return;
            var payload=clone(draft);saving=true;state();message('');
            try{
                var response=await fetch(editor.dataset.saveUrl,{method:'POST',credentials:'same-origin',body:new URLSearchParams({layoutJson:JSON.stringify(payload),expectedOrganizationPartyId:editor.dataset.organization,moquiSessionToken:editor.dataset.token}),signal:AbortSignal.timeout(15000)});
                if(!response.ok)throw new Error('Could not save the layout. Check your connection and access.');
                var result=await response.json();if(!result.success)throw new Error(result.error||'The layout was not saved.');
                initial=payload;if(broadcast)broadcast.postMessage(payload);
                message('Layout saved for this business. Billing tabs in this browser update automatically.');
            }catch(error){message(error.message||'Could not save the layout.',true);}
            finally{saving=false;refresh(false);}
        });
        refresh(true);
    }
    function bootTerminal() {
        if(typeof document==='undefined')return;
        var root=document.querySelector('#pos-terminal-root[data-pos-layout-spec]');
        if(!root||root.dataset.posLayoutBound)return;
        if(runtime)runtime.dispose();
        root.dataset.posLayoutBound='1';
        var spec=parse(root.dataset.posLayoutSpec);if(!spec.buttons)return;
        var config=normalize(spec,parse(root.dataset.posLayoutConfig)), scheduled=false, observer;
        function controls(def){
            var unit=root.querySelector(def.selector);if(!unit)return null;
            var control=unit.matches('details')?unit.querySelector('summary'):def.id==='held'?unit.querySelector('summary,button'):unit;
            if(!control)return null;
            if(def.group!=='cart'){var form=control.closest('form');if(form)unit=form;}
            return {unit:unit,control:control};
        }
        function reorder(parent,nodes){
            if(!parent)return;
            var current=Array.from(parent.children).filter(function(node){return nodes.includes(node);});
            if(current.length===nodes.length&&current.every(function(node,i){return node===nodes[i];}))return;
            nodes.forEach(function(node){if(node.parentElement===parent)parent.appendChild(node);});
        }
        function apply(){
            scheduled=false;if(!root.isConnected)return;if(observer)observer.disconnect();
            root.dataset.posButtonSize=config.size;root.dataset.posShortcutHints=String(config.showHints);
            var found=Object.create(null);
            spec.buttons.forEach(function(def){
                var entry=config.buttons.find(function(b){return b.id===def.id;}), pair=controls(def);if(!pair)return;
                found[def.id]=pair.unit;pair.unit.dataset.posCustomAction=def.id;
                if(pair.unit.hidden===entry.visible)pair.unit.hidden=!entry.visible;
                var key=entry.visible?entry.shortcut:'';
                if(pair.control.getAttribute('aria-keyshortcuts')!==key)pair.control.setAttribute('aria-keyshortcuts',key);
                var badge=pair.control.querySelector('kbd');
                if(!badge){badge=element('kbd');pair.control.appendChild(badge);}
                badge.dataset.posShortcut='1';
                if(badge.textContent!==key)badge.textContent=key;
                badge.hidden=!config.showHints||!key;
            });
            var ordered=function(position){return config.buttons.filter(function(b){return b.position===position;}).map(function(b){return found[b.id];}).filter(Boolean);};
            var bar=root.querySelector('.nb-actionbar'), spacer=bar&&bar.querySelector('.nb-hspace'), customize=bar&&bar.querySelector('.pos-layout-link');
            reorder(bar,ordered('toolbar-start').concat(spacer?[spacer]:[],ordered('toolbar-end'),customize?[customize]:[]));
            reorder(root.querySelector('.pos-reference-payments'),ordered('payments-start').concat(ordered('payments-end')));
            if(observer)observer.observe(root,{childList:true,subtree:true});
        }
        function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(apply);}}
        function onKey(event){
            if(!root.isConnected||event.isComposing)return;
            var key=event.key.length===1?event.key.toUpperCase():event.key;
            if(!spec.shortcuts.includes(key)||!key)return;
            var typing=event.target.closest&&event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]');
            if(typing&&key.length===1)return;
            var modal=Array.from(document.querySelectorAll('[role=dialog],#posCashTenderOverlay,#posPayConfirmOverlay,#pos-history-overlay,#posCustomerOverlay,#posCreditOverlay,#posCloseSessionOverlay,.pos-split-panel,.pos-cash-panel'))
                .some(function(node){return node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden';});
            if(modal)return;
            event.stopImmediatePropagation();
            if(event.ctrlKey||event.altKey||event.metaKey||event.shiftKey)return;
            event.preventDefault();if(event.repeat)return;
            var entry=config.buttons.find(function(b){return b.visible&&b.shortcut===key;});if(!entry)return;
            var pair=controls(spec.buttons.find(function(b){return b.id===entry.id;}));
            if(pair&&!pair.unit.hidden&&!pair.control.disabled&&pair.control.getClientRects().length)pair.control.click();
        }
        document.addEventListener('keydown',onKey,true);
        observer=new MutationObserver(function(changes){
            if(changes.some(function(change){var target=change.target;return target.nodeType===1&&(target===root||target.matches('.pos-cart-heading')||target.closest('.pos-summary,.nb-actionbar'));}))schedule();
        });apply();
        var broadcast=channel(root.dataset.organization,function(value){if(!validate(spec,value)){config=normalize(spec,value);apply();}});
        runtime={dispose:function(){observer.disconnect();document.removeEventListener('keydown',onKey,true);if(broadcast)broadcast.close();}};
    }
    var api={defaults:defaults,validate:validate,normalize:normalize,move:move,bootEditor:bootEditor,bootTerminal:bootTerminal};
    global.PosBillingLayout=api;
    if(typeof module!=='undefined'&&module.exports)module.exports=api;
    if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){bootEditor();bootTerminal();});else{bootEditor();bootTerminal();}}
}(typeof window!=='undefined'?window:globalThis));
