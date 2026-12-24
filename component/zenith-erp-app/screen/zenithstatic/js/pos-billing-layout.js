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
        var canEdit=editor.dataset.canEdit==='true', saving=false, dragged=null, selected='cash', previewView='list', history=[];
        var list=editor.querySelector('#pbl-button-list'), preview=editor.querySelector('#pbl-preview');
        var size=editor.querySelector('#pbl-size'), hints=editor.querySelector('#pbl-hints');
        var save=editor.querySelector('#pbl-save'), reset=editor.querySelector('#pbl-reset'), notice=editor.querySelector('.pbl-notice');
        var broadcast=channel(editor.dataset.organization);
        var chooser=editor.querySelector('#pbl-choose'), undo=editor.querySelector('#pbl-undo');
        function message(text, error) { notice.textContent=text;notice.classList.toggle('is-error',!!error); }
        function state() {
            var error=validate(spec,draft), dirty=JSON.stringify(draft)!==JSON.stringify(initial);
            editor.querySelector('#pbl-state').textContent=error || (dirty?'Unsaved changes':'Saved layout');
            editor.querySelector('#pbl-state').classList.toggle('is-error',!!error);
            editor.querySelectorAll('input,select,button').forEach(function(control){control.disabled=control.hasAttribute('data-pbl-local')?false:!canEdit||saving;});
            save.disabled=!canEdit||saving||!!error||!dirty;save.textContent=saving?'Saving…':'Save layout';
            undo.disabled=!canEdit||saving||!history.length;
            list.querySelectorAll('[data-move]').forEach(function(button){
                var b=draft.buttons.find(function(item){return item.id===button.closest('.pbl-row').dataset.id;});
                var peers=draft.buttons.filter(function(item){return item.position===b.position;});
                button.disabled=!canEdit||saving||!peers[peers.indexOf(b)+Number(button.dataset.move)];
            });
            size.value=draft.size;hints.checked=draft.showHints;
        }
        function remember(){history.push(clone(draft));if(history.length>30)history.shift();}
        function selectButton(id,focus){
            selected=id;chooser.value=id;
            list.querySelectorAll('.pbl-row').forEach(function(row){row.hidden=row.dataset.id!==id;});
            list.querySelectorAll('.pbl-group').forEach(function(group){group.hidden=!group.querySelector('.pbl-row:not([hidden])');});
            preview.querySelectorAll('.pbl-preview-button').forEach(function(button){button.setAttribute('aria-pressed',String(button.dataset.id===id));});
            var def=spec.buttons.find(function(item){return item.id===id;});
            editor.querySelector('#pbl-selected-name').textContent=def.label;
            editor.querySelector('#pbl-selected-help').textContent=draft.buttons.find(function(b){return b.id===id;}).visible?'Changes appear in the preview straight away.':'This button is hidden. Turn it on to bring it back.';
            if(focus){chooser.focus();if(global.matchMedia('(max-width: 1000px)').matches)chooser.scrollIntoView({block:'center',behavior:'instant'});}
        }
        function previewIcon(id){
            var paths={back:'m12 19-7-7 7-7M5 12h14',modes:'M4 5h16M4 12h16M4 19h16',tax:'m6 18 12-12M7 6h.01M17 18h.01',held:'M7 4h10v16H7zM10 8h4M10 12h4',history:'M3 12a9 9 0 1 0 3-6M3 3v6h6M12 7v5l3 2',redeem:'M3 8h18v4H3zM5 12v8h14v-8M12 8v12M12 8C4 8 6 1 10 4l2 4c8 0 6-7 2-4z',discount:'m6 18 12-12M7 6h.01M17 18h.01',close:'M12 3v9M6 5a9 9 0 1 0 12 0',fullscreen:'M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5',cash:'M3 6h18v12H3zM12 9v6M10 10h3M11 14h3',card:'M3 5h18v14H3zM3 10h18M6 15h4',credit:'M3 4h18v16H3zM3 9h18M7 13v3M11 13v3',upi:'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h3v3h3v3h-6z',split:'M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4',hold:'M8 4v16M16 4v16',clear:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7'};
            var svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');
            svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');path.setAttribute('d',paths[id]||paths.modes);svg.appendChild(path);return svg;
        }
        function drawPreview() {
            preview.replaceChildren();preview.dataset.size=draft.size;preview.dataset.view=previewView;
            function zoneFor(position){
                var zone=element('section',null,'pbl-zone');zone.dataset.position=position;
                zone.setAttribute('aria-label',spec.positions[position]);
                zone.appendChild(element('h3',spec.positions[position].replace('Toolbar ·','Top bar ·')));
                var controls=element('div',null,'pbl-preview-buttons');
                draft.buttons.filter(function(b){return b.position===position&&b.visible;}).forEach(function(b){
                    var def=spec.buttons.find(function(d){return d.id===b.id;}), button=element('button',null,'pbl-preview-button');
                    button.type='button';button.dataset.id=b.id;button.draggable=canEdit&&!saving;button.setAttribute('data-pbl-local','');
                    button.setAttribute('aria-label','Customize '+def.label);button.setAttribute('aria-pressed',String(selected===b.id));
                    button.appendChild(previewIcon(b.id));button.appendChild(element('span',def.label));
                    if(draft.showHints&&b.shortcut)button.appendChild(element('kbd',b.shortcut));
                    controls.appendChild(button);
                });
                if(!controls.children.length)controls.appendChild(element('span','Empty area — move a button here','pbl-empty'));
                zone.appendChild(controls);return zone;
            }
            var header=element('div',null,'pbl-register-header');
            header.appendChild(element('strong','POS · Main counter'));header.appendChild(element('span','Sample bill · not a sale'));preview.appendChild(header);
            var toolbar=element('div',null,'pbl-register-toolbar');toolbar.append(zoneFor('toolbar-start'),zoneFor('toolbar-end'));preview.appendChild(toolbar);
            var body=element('div',null,'pbl-register-body');
            var products=element('section',null,'pbl-sample-products');products.appendChild(element('h3','All items'));
            [['Tea','₹25'],['Bread','₹60'],['Cake slice','₹85'],['Coffee','₹40']].forEach(function(item){var card=element('div',null,'pbl-sample-product');card.append(element('span',item[0]),element('strong',item[1]));products.appendChild(card);});body.appendChild(products);
            var bill=element('section',null,'pbl-sample-bill'), heading=element('div',null,'pbl-sample-heading');heading.append(element('strong','Bill items (2)'),zoneFor('cart'));bill.appendChild(heading);
            var table=element('table',null,'pbl-sample-table');table.setAttribute('aria-label','Sample bill items');
            var thead=element('thead'),tr=element('tr');['Item','Rate','Qty','Amount'].forEach(function(text){var th=element('th',text);th.scope='col';tr.appendChild(th);});thead.appendChild(tr);table.appendChild(thead);
            var tbody=element('tbody');[['Tea','₹25','1','₹25'],['Cake slice','₹85','1','₹85']].forEach(function(item){var row=element('tr');item.forEach(function(text){row.appendChild(element('td',text));});tbody.appendChild(row);});table.appendChild(tbody);bill.appendChild(table);
            bill.appendChild(element('div','Search by product name or scan a barcode…','pbl-sample-search'));
            var total=element('div',null,'pbl-sample-total');total.append(element('strong','Total'),element('strong','₹110.00'));bill.appendChild(total);body.appendChild(bill);preview.appendChild(body);
            var payments=element('div',null,'pbl-register-payments');payments.append(zoneFor('payments-start'),zoneFor('payments-end'));preview.appendChild(payments);
            var hidden=draft.buttons.filter(function(b){return !b.visible;});
            editor.querySelector('#pbl-hidden-help').textContent=hidden.length?hidden.length+' hidden '+(hidden.length===1?'button':'buttons')+' — choose one from “Button to change” to show it again.':'All buttons are shown';
            chooser.replaceChildren();spec.buttons.forEach(function(def){var b=draft.buttons.find(function(item){return item.id===def.id;}),option=element('option',def.label+(b.visible?'':' (hidden)'));option.value=def.id;chooser.appendChild(option);});
        }
        function drawList() {
            list.replaceChildren();
            ['toolbar','payments','cart'].forEach(function(group){
                var section=element('section',null,'pbl-group');section.appendChild(element('h2',group==='toolbar'?'Toolbar':group==='payments'?'Payment buttons':'Cart controls'));
                draft.buttons.filter(function(b){return spec.buttons.find(function(d){return d.id===b.id;}).group===group;}).forEach(function(b){
                    var def=spec.buttons.find(function(d){return d.id===b.id;}), row=element('div',null,'pbl-row');row.dataset.id=b.id;row.hidden=b.id!==selected;
                    var check=element('input');check.type='checkbox';check.checked=b.visible;check.dataset.field='visible';check.id='pbl-'+b.id+'-visible';
                    var label=element('label','Show this button','pbl-visible');label.htmlFor=check.id;label.prepend(check);row.appendChild(label);
                    [['position','Where should it go?',positions(spec,b.id)],['shortcut','Keyboard shortcut',spec.shortcuts]].forEach(function(field){
                        var holder=element('label',field[1]), select=element('select');select.dataset.field=field[0];
                        select.setAttribute('aria-label',def.label+' '+field[1].toLowerCase());
                        field[2].forEach(function(v){var option=element('option',field[0]==='position'?spec.positions[v]:v||'None');option.value=v;select.appendChild(option);});
                        select.value=b[field[0]];holder.appendChild(select);row.appendChild(holder);
                    });
                    var order=element('div',null,'pbl-order');
                    [-1,1].forEach(function(delta){var button=element('button',delta<0?'← Move earlier':'Move later →','pbl-button');button.type='button';button.dataset.move=String(delta);button.setAttribute('aria-label','Move '+def.label+(delta<0?' up':' down'));order.appendChild(button);});
                    row.appendChild(order);section.appendChild(row);
                });list.appendChild(section);
            });
        }
        function refresh(redraw,focusId){if(redraw)drawList();drawPreview();selectButton(selected,false);state();if(focusId){var target=list.querySelector('[data-id="'+focusId+'"] [data-move]:not(:disabled)');(target||chooser).focus();}}
        chooser.addEventListener('change',function(){selectButton(chooser.value,false);});
        preview.addEventListener('click',function(event){var button=event.target.closest('.pbl-preview-button');if(button)selectButton(button.dataset.id,true);});
        editor.querySelectorAll('[data-preview-view]').forEach(function(button){button.addEventListener('click',function(){previewView=button.dataset.previewView;editor.querySelectorAll('[data-preview-view]').forEach(function(b){b.setAttribute('aria-pressed',String(b===button));});drawPreview();selectButton(selected,false);});});
        undo.addEventListener('click',function(){if(!canEdit||saving||!history.length)return;draft=history.pop();message('Last change undone');refresh(true);});
        list.addEventListener('change',function(event){
            var row=event.target.closest('.pbl-row');if(!row||!canEdit||saving)return;
            var b=draft.buttons.find(function(item){return item.id===row.dataset.id;});
            remember();b[event.target.dataset.field]=event.target.type==='checkbox'?event.target.checked:event.target.value;
            message('');refresh(false);
        });
        list.addEventListener('click',function(event){var button=event.target.closest('[data-move]');if(!button||!canEdit||saving)return;
            var id=button.closest('.pbl-row').dataset.id;remember();move(draft,id,Number(button.dataset.move));refresh(true,id);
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
            remember();selected=id;current.position=zone.dataset.position;draft.buttons=draft.buttons.filter(function(b){return b.id!==id;});
            var index=target?draft.buttons.findIndex(function(b){return b.id===target.dataset.id;}):-1;
            if(index<0){var peers=draft.buttons.map(function(b,i){return b.position===current.position?i:-1;}).filter(function(i){return i>=0;});index=peers.length?peers[peers.length-1]+1:draft.buttons.length;}
            draft.buttons.splice(index,0,current);message('');refresh(true,id);
        });
        size.addEventListener('change',function(){if(!canEdit||saving)return;remember();draft.size=size.value;refresh(false);});
        hints.addEventListener('change',function(){if(!canEdit||saving)return;remember();draft.showHints=hints.checked;refresh(false);});
        reset.addEventListener('click',function(){if(!canEdit||saving)return;remember();draft=defaults(spec);message(JSON.stringify(draft)===JSON.stringify(initial)?'Default layout is already active.':'Default layout ready. Save layout to apply it.');refresh(true);});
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
