/* POS layout preferences, with an explicit tax policy while its toggle is hidden. */
(function (global) {
    'use strict';
    if (global.PosBillingLayout && global.PosBillingLayout.version===9) { global.PosBillingLayout.bootEditor(); global.PosBillingLayout.bootTerminal(); return; }
    var runtime = null;
    function defaults(spec) {
        return {version:1,size:'comfortable',showHints:true,hiddenTaxMode:'N',buttons:spec.buttons.map(function (b) {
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
        if(value.hiddenTaxMode!==undefined&&!['Y','N'].includes(value.hiddenTaxMode))return 'Choose Tax On or Tax Off when the button is hidden.';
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
        return {version:1,size:value.size,showHints:value.showHints,hiddenTaxMode:value.hiddenTaxMode||'N',buttons:value.buttons.map(function(b){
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
    function controls(root,def){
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
    function decorate(root,spec,config){
        root.dataset.posButtonSize=config.size;root.dataset.posShortcutHints=String(config.showHints);
        var found=Object.create(null);
        spec.buttons.forEach(function(def){
            var entry=config.buttons.find(function(b){return b.id===def.id;}), pair=controls(root,def);if(!pair)return;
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
    }
    function bootEditor() {
        if (typeof document==='undefined') return;
        var editor=document.getElementById('pos-layout-editor');
        if (!editor || editor.dataset.layoutBound) return;
        editor.dataset.layoutBound='1';
        var spec=parse(editor.dataset.posLayoutSpec);if(!spec.buttons)return;
        var initial=normalize(spec,parse(editor.dataset.posLayoutConfig)), draft=clone(initial);
        var canEdit=editor.dataset.canEdit==='true', saving=false, selected='cash', previewView='list', history=[];
        // Keep this tab's editor state across refresh; only Save changes live billing.
        var draftKey=editor.dataset.userId&&editor.dataset.organization?'pos-layout-editor:'+editor.dataset.userId+':'+editor.dataset.organization:null;
        try {
            var remembered=draftKey&&parse(global.sessionStorage.getItem(draftKey));
            if(remembered){
                if(spec.buttons.some(function(b){return b.id===remembered.selected;}))selected=remembered.selected;
                if(['list','grid'].includes(remembered.view))previewView=remembered.view;
                // A newer server preference wins over a draft based on an older saved layout.
                if(canEdit&&!validate(spec,remembered.draft)&&JSON.stringify(remembered.saved)===JSON.stringify(initial)){
                    draft=normalize(spec,remembered.draft);
                    if(JSON.stringify(draft)!==JSON.stringify(initial))history.push(clone(initial));
                }
            }
        }catch(_){} // Storage may be disabled; saving still works normally.
        function rememberEditor(){
            if(!draftKey)return;
            try { global.sessionStorage.setItem(draftKey,JSON.stringify({saved:initial,draft:canEdit?draft:initial,selected:selected,view:previewView})); }catch(_){}
        }
        editor.querySelectorAll('[data-preview-view]').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.previewView===previewView));});
        var list=editor.querySelector('#pbl-button-list'), preview=editor.querySelector('#pbl-preview');
        var size=editor.querySelector('#pbl-size'), hints=editor.querySelector('#pbl-hints'), taxMode=editor.querySelector('#pbl-hidden-tax');
        var save=editor.querySelector('#pbl-save'), reset=editor.querySelector('#pbl-reset'), notice=editor.querySelector('.pbl-notice');
        var broadcast=channel(editor.dataset.organization);
        var chooser=editor.querySelector('#pbl-choose'), undo=editor.querySelector('#pbl-undo');
        var frame=null,previewRoot=null,previewDocument=null,previewRequest=0,previewTaxOn='N',previewStatus=element('p','Loading your POS billing screen…','pbl-preview-status');
        previewStatus.setAttribute('role','status');preview.appendChild(previewStatus);
        var previewRetry=element('button','Try again','pbl-button pbl-preview-retry');previewRetry.type='button';previewRetry.hidden=true;previewRetry.setAttribute('data-pbl-local','');previewRetry.addEventListener('click',loadPreview);preview.appendChild(previewRetry);
        function message(text, error) { notice.textContent=text;notice.classList.toggle('is-error',!!error); }
        function state() {
            var error=validate(spec,draft), dirty=JSON.stringify(draft)!==JSON.stringify(initial);
            editor.querySelector('#pbl-state').textContent=error || (dirty?'Unsaved':'Saved');
            editor.querySelector('#pbl-state').classList.toggle('is-error',!!error);
            editor.querySelectorAll('input,select,button').forEach(function(control){control.disabled=control.hasAttribute('data-pbl-local')?false:!canEdit||saving;});
            save.disabled=!canEdit||saving||!!error||!dirty;save.textContent=saving?'Saving…':'Save';
            undo.disabled=!canEdit||saving||!history.length;
            list.querySelectorAll('[data-move]').forEach(function(button){
                var b=draft.buttons.find(function(item){return item.id===button.closest('.pbl-row').dataset.id;});
                var peers=draft.buttons.filter(function(item){return item.position===b.position;});
                button.disabled=!canEdit||saving||!peers[peers.indexOf(b)+Number(button.dataset.move)];
            });
            size.value=draft.size;hints.checked=draft.showHints;taxMode.value=draft.hiddenTaxMode;editor.querySelector('#pbl-tax-options').hidden=selected!=='tax';
            rememberEditor();
        }
        function remember(){history.push(clone(draft));if(history.length>30)history.shift();}
        function selectButton(id,focus){
            selected=id;chooser.value=id;
            list.querySelectorAll('.pbl-row').forEach(function(row){row.hidden=row.dataset.id!==id;});
            list.querySelectorAll('.pbl-group').forEach(function(group){group.hidden=!group.querySelector('.pbl-row:not([hidden])');});
            if(previewRoot)previewRoot.querySelectorAll('.pbl-preview-button').forEach(function(button){button.setAttribute('aria-pressed',String(button.dataset.id===id));});
            editor.querySelector('#pbl-tax-options').hidden=id!=='tax';
            rememberEditor();
            if(focus){chooser.focus();if(global.matchMedia('(max-width: 1000px)').matches)chooser.scrollIntoView({block:'center',behavior:'instant'});}
        }
        function fitPreview(){
            if(!frame)return;
            var width=preview.clientWidth,height=preview.clientHeight;if(!width||!height)return;
            var scale=Math.min(1,width/1280,height/800);
            frame.style.width=(width/scale)+'px';frame.style.height=(height/scale)+'px';frame.style.transform='scale('+scale+')';
        }
        if(global.ResizeObserver){var previewResize=new ResizeObserver(function(){if(!editor.isConnected){previewResize.disconnect();return;}fitPreview();});previewResize.observe(preview);}
        function drawPreview() {
            if(previewRoot){
                var taxLabel=previewRoot.querySelector('.nb-tax__lbl'),taxButton=previewRoot.querySelector('.nb-toggle'),taxEntry=draft.buttons.find(function(b){return b.id==='tax';}),shownTax=taxEntry.visible?previewTaxOn:draft.hiddenTaxMode;
                if(taxLabel)taxLabel.textContent='Tax: '+(shownTax==='Y'?'On':'Off');if(taxButton)taxButton.classList.toggle('on',shownTax==='Y');
                decorate(previewRoot,spec,draft);
                previewDocument.body.classList.toggle('pos-mode-normal',previewView==='list');
                previewDocument.body.classList.toggle('pos-mode-advanced',previewView==='grid');
                spec.buttons.forEach(function(def){
                    var pair=controls(previewRoot,def);if(!pair)return;
                    var entry=draft.buttons.find(function(b){return b.id===def.id;});
                    pair.control.classList.add('pbl-preview-button');pair.control.dataset.id=def.id;
                    pair.control.setAttribute('aria-label','Customize '+def.label);pair.control.setAttribute('aria-pressed',String(selected===def.id));
                    pair.control.disabled=false;pair.control.draggable=false;
                    pair.unit.dataset.position=entry.position;
                });
                var toolbar=previewRoot.querySelector('.nb-actionbar'),payments=previewRoot.querySelector('.pos-reference-payments');
                if(toolbar)toolbar.dataset.position='toolbar-start';if(payments)payments.dataset.position='payments-start';
            }
            chooser.replaceChildren();spec.buttons.forEach(function(def){var b=draft.buttons.find(function(item){return item.id===def.id;}),option=element('option',def.label+(b.visible?'':' (hidden)'));option.value=def.id;chooser.appendChild(option);});
        }
        async function loadPreview(){
            var request=++previewRequest;previewRetry.hidden=true;if(frame)frame.remove();frame=null;previewRoot=null;previewDocument=null;previewStatus.hidden=false;previewStatus.classList.remove('is-error');previewStatus.textContent='Loading your POS billing screen…';
            var sampleNote=editor.querySelector('#pbl-sample-note');
            sampleNote.hidden=true;
            try{
                async function fetchTerminal(path){
                    var url=new URL(path,location.href);
                    url.pathname=url.pathname.replace(/^\/qapps\//,'/apps/');
                    if(url.origin!==location.origin||!/\/pos\/Terminal$/.test(url.pathname))throw new Error('Reopen the POS customizer to load an authorized billing page.');
                    var sessionId=url.searchParams.get('sessionId');
                    url.search=new URLSearchParams(sessionId?{sessionId:sessionId,newCart:'Y'}:{layoutPreview:'Y'}).toString();
                    var response=await fetch(url,{credentials:'same-origin',signal:AbortSignal.timeout(20000)});
                    if(!response.ok)throw new Error('Could not load the billing page. Check your connection and POS access.');
                    var source=new DOMParser().parseFromString(await response.text(),'text/html');
                    return {source:source,url:response.url,root:source.querySelector('#pos-terminal-root')};
                }
                var terminal=await fetchTerminal(editor.dataset.previewUrl||editor.dataset.sampleUrl);
                if(!terminal.root&&editor.dataset.previewUrl)terminal=await fetchTerminal(editor.dataset.sampleUrl);
                if(request!==previewRequest||!editor.isConnected)return;
                var source=terminal.source,root=terminal.root;
                if(!root)throw new Error('Could not load the POS preview.');
                if(root.dataset.organization!==editor.dataset.organization)throw new Error('Your active business changed. Reopen the customizer.');
                sampleNote.hidden=root.dataset.layoutSample!=='true';
                root.removeAttribute('inert');
                // Preserve the real server-rendered terminal, but none of its executable behavior.
                var doc=document.implementation.createHTMLDocument('POS billing layout');
                var policy=doc.createElement('meta');policy.httpEquiv='Content-Security-Policy';
                policy.content="default-src 'none'; script-src 'none'; connect-src 'none'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; form-action 'none'; base-uri 'none'";doc.head.prepend(policy);
                source.querySelectorAll('link[rel=stylesheet]').forEach(function(link){var asset=new URL(link.getAttribute('href'),terminal.url);if(asset.origin===location.origin){var copy=link.cloneNode(true);copy.href=asset.href;doc.head.appendChild(copy);}});
                source.querySelectorAll('style').forEach(function(style){doc.head.appendChild(style.cloneNode(true));});
                root.querySelectorAll('script,iframe,object,embed,base,meta,link,style,input[type=hidden],.pos-layout-link').forEach(function(node){node.remove();});
                [root].concat(Array.from(root.querySelectorAll('*'))).forEach(function(node){
                    Array.from(node.attributes).forEach(function(attribute){if(/^on/i.test(attribute.name)||['action','formaction','href','target','srcdoc','srcset'].includes(attribute.name))node.removeAttribute(attribute.name);});
                    if(node.tagName==='BUTTON')node.type='button';
                    if(node.matches('input,select,textarea'))node.disabled=true;
                    if(node.hasAttribute('src')){var src=node.getAttribute('src'),asset=new URL(src,terminal.url);if(asset.origin===location.origin)node.setAttribute('src',asset.href);else if(!src.startsWith('data:image/'))node.removeAttribute('src');}
                });
                doc.body.className=source.body.className+' Terminal pos-mode-normal';
                doc.body.classList.remove('pos-mode-advanced');
                var wrap=doc.createElement('div');wrap.className='z-pos-page';wrap.appendChild(root);doc.body.appendChild(wrap);
                var selectedStyle=doc.createElement('style');selectedStyle.textContent='.pbl-preview-button {cursor:pointer!important} .pbl-preview-button[aria-pressed=true]{outline:3px solid #0868ef!important;outline-offset:2px!important}';doc.head.appendChild(selectedStyle);
                frame=element('iframe');frame.title='Your POS billing page';frame.setAttribute('sandbox','allow-same-origin');frame.className='pbl-terminal-frame';
                frame.addEventListener('load',function(){
                    if(request!==previewRequest||!editor.isConnected)return;
                    previewDocument=frame.contentDocument;previewRoot=previewDocument.getElementById('pos-terminal-root');
                    if(!previewRoot)return;
                    previewTaxOn=previewRoot.querySelector('.nb-toggle')?.classList.contains('on')?'Y':'N';
                    previewStatus.hidden=true;
                    previewDocument.addEventListener('click',function(event){event.preventDefault();event.stopImmediatePropagation();var button=event.target.closest('.pbl-preview-button');if(button)selectButton(button.dataset.id,true);},true);
                    previewDocument.addEventListener('submit',function(event){event.preventDefault();},true);
                    previewDocument.addEventListener('keydown',function(event){if(event.key==='Tab')return;event.preventDefault();if(['Enter',' '].includes(event.key)){var button=event.target.closest('.pbl-preview-button');if(button)selectButton(button.dataset.id,true);}},true);
                    fitPreview();drawPreview();selectButton(selected,false);
                },{once:true});
                frame.srcdoc='<!doctype html>'+doc.documentElement.outerHTML;preview.appendChild(frame);
            }catch(error){if(request!==previewRequest||!editor.isConnected)return;previewStatus.textContent=error.message||'Could not load the POS billing page. Reload to try again.';previewStatus.classList.add('is-error');previewRetry.hidden=false;}
        }
        function drawList() {
            list.replaceChildren();
            ['toolbar','payments','cart'].forEach(function(group){
                var section=element('section',null,'pbl-group');section.appendChild(element('h2',group==='toolbar'?'Toolbar':group==='payments'?'Payment buttons':'Cart controls'));
                draft.buttons.filter(function(b){return spec.buttons.find(function(d){return d.id===b.id;}).group===group;}).forEach(function(b){
                    var def=spec.buttons.find(function(d){return d.id===b.id;}), row=element('div',null,'pbl-row');row.dataset.id=b.id;row.hidden=b.id!==selected;
                    var check=element('input');check.type='checkbox';check.checked=b.visible;check.dataset.field='visible';check.id='pbl-'+b.id+'-visible';
                    var label=element('label','Show button','pbl-visible');label.htmlFor=check.id;label.prepend(check);row.appendChild(label);
                    [['position','Position',positions(spec,b.id)],['shortcut','Shortcut',spec.shortcuts]].forEach(function(field){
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
        size.addEventListener('change',function(){if(!canEdit||saving)return;remember();draft.size=size.value;refresh(false);});
        taxMode.addEventListener('change',function(){if(!canEdit||saving)return;remember();draft.hiddenTaxMode=taxMode.value;refresh(false);});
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
                message('Layout saved');
            }catch(error){message(error.message||'Could not save the layout.',true);}
            finally{saving=false;refresh(false);}
        });
        var counter=editor.querySelector('#pbl-preview-session');if(counter)counter.addEventListener('change',function(){
            var url=new URL(editor.dataset.sampleUrl,location.href);url.search='';
            if(counter.value)url.searchParams.set('sessionId',counter.value);
            editor.dataset.previewUrl=counter.value?url.href:'';
            loadPreview();
        });
        refresh(true);loadPreview();
    }
    function bootTerminal() {
        if(typeof document==='undefined')return;
        var root=document.querySelector('#pos-terminal-root[data-pos-layout-spec]');
        if(!root||root.dataset.posLayoutBound)return;
        if(runtime)runtime.dispose();
        root.dataset.posLayoutBound='1';
        var spec=parse(root.dataset.posLayoutSpec);if(!spec.buttons)return;
        // Opt-in: do nothing unless this org has SAVED a billing layout. With no saved layout the
        // terminal keeps its native rendering and its own F-key handler — no remap, no key capture,
        // no barcode interference. A strict no-op for every tenant that has not customised. (bound flag
        // is already set above, so this never re-tries.)
        var savedConfig=parse(root.dataset.posLayoutConfig);
        if(!savedConfig||savedConfig.version!==1)return;
        var config=normalize(spec,savedConfig), scheduled=false, observer;
        function apply(){
            scheduled=false;if(!root.isConnected)return;if(observer)observer.disconnect();
            decorate(root,spec,config);
            var tax=config.buttons.find(function(b){return b.id==='tax';}),policy=tax&&!tax.visible?config.hiddenTaxMode:'';
            if(root.dataset.posHiddenTax!==policy){root.dataset.posHiddenTax=policy;document.dispatchEvent(new CustomEvent('pos-layout-tax-policy',{detail:{taxOn:policy}}));}
            if(observer)observer.observe(root,{childList:true,subtree:true});
        }
        function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(apply);}}
        function onKey(event){
            if(!root.isConnected)return;
            if(event.ctrlKey||event.altKey||event.metaKey||event.shiftKey)return; // never swallow modified keys (Ctrl+C/Ctrl+F etc. reach other handlers)
            var key=event.key.length===1?event.key.toUpperCase():event.key;
            if(!spec.shortcuts.includes(key)||!key)return;                       // only F-keys are shortcuts now (no bare letters) -> barcode chars never reach here
            var typing=event.target.closest&&event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]');
            if(typing&&key.length===1)return;
            var modal=Array.from(document.querySelectorAll('[role=dialog],#posCashTenderOverlay,#posPayConfirmOverlay,#pos-history-overlay,#posCustomerOverlay,#posCreditOverlay,#posCloseSessionOverlay,#pos-free-approval,#posWhatsAppDialog,#posOfflineDialog,.pos-split-panel,.pos-cash-panel'))
                .some(function(node){return node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden';});
            if(modal)return;
            var entry=config.buttons.find(function(b){return b.visible&&b.shortcut===key;});
            // The saved layout owns its keys and the default ones. If a key's button was hidden, moved or is unavailable,
            // the key does nothing: the built-in handler would still press the old button. Other keys pass through.
            if(!entry&&!spec.buttons.some(function(b){return b.shortcut===key;}))return;
            event.preventDefault();event.stopImmediatePropagation();
            if(!entry||event.repeat)return;
            var pair=controls(root,spec.buttons.find(function(b){return b.id===entry.id;}));
            if(!pair||pair.unit.hidden||pair.control.disabled||!pair.control.getClientRects().length)return;
            pair.control.click();
        }
        // Nobody can click a hidden button, so a click on one comes from a key, such as Enter on a button hidden while it was highlighted.
        function onClick(event){
            if(!event.target.closest||!event.target.closest('[data-pos-custom-action][hidden]'))return;
            event.preventDefault();event.stopImmediatePropagation();
        }
        document.addEventListener('keydown',onKey,true);
        window.addEventListener('click',onClick,true);
        observer=new MutationObserver(function(changes){
            if(changes.some(function(change){var target=change.target;return target.nodeType===1&&(target===root||target.matches('.pos-cart-heading')||target.closest('.pos-summary,.nb-actionbar'));}))schedule();
        });apply();
        var broadcast=channel(root.dataset.organization,function(value){if(!validate(spec,value)){config=normalize(spec,value);apply();}});
        runtime={dispose:function(){observer.disconnect();document.removeEventListener('keydown',onKey,true);window.removeEventListener('click',onClick,true);if(broadcast)broadcast.close();}};
    }
    var api={version:9,defaults:defaults,validate:validate,normalize:normalize,move:move,bootEditor:bootEditor,bootTerminal:bootTerminal};
    global.PosBillingLayout=api;
    if(typeof module!=='undefined'&&module.exports)module.exports=api;
    if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){bootEditor();bootTerminal();});else{bootEditor();bootTerminal();}}
}(typeof window!=='undefined'?window:globalThis));
