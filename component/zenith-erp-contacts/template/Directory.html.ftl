<main id="zenithContactsDirectory" class="workspace" data-model="${directoryModelJson?html}" data-token="${ec.web.sessionToken?html}">
<div class="heading">
<div>
<h1 id="zcd-pageTitle">${directoryModel.title?html}</h1>
<div class="sub" id="zcd-totalText">14 contacts</div>
</div>
<div class="heading-actions">
<button class="btn" id="zcd-export">
<span data-icon="download">
</span> Export CSV</button>
<button class="btn" id="zcd-exportExcel" hidden>
<span data-icon="download">
</span> Export Excel</button>
<div class="relative">
<button class="btn primary" id="zcd-newContact" aria-expanded="false">
<span data-icon="plus">
</span> <span id="zcd-newLabel">New Contact</span> <span data-icon="down">
</span>
</button>
<div class="popover" id="zcd-newMenu" hidden>
<button class="menuitem" data-create="Person">
<span data-icon="user">
</span> Add Person</button>
<button class="menuitem" data-create="Organization">
<span data-icon="building">
</span> Add Company</button>
</div>
</div>
</div>
</div>
<section class="card">
<div class="toolbar">
<div class="search">
<span data-icon="search">
</span>
<input id="zcd-search" placeholder="Search by name, phone, email, GSTIN or contact ID" aria-label="Search contacts">
<button class="iconbtn" id="zcd-clearSearch" title="Clear search" data-icon="close" hidden>
</button>
</div>
<div class="toolbar-actions">
<label class="switchlabel" for="zcd-showDisabled">
<span>Show Disabled</span>
<input type="checkbox" role="switch" id="zcd-showDisabled">
<span class="switchtrack" aria-hidden="true">
</span>
</label>
<div class="relative">
<button class="btn filterbutton" id="zcd-filterButton" aria-expanded="false" aria-controls="zcd-filterPanel" aria-haspopup="dialog">
<span data-icon="filter">
</span> Filters <span class="countbadge" id="zcd-filterCount" hidden>
</span>
</button>
</div>
</div>
</div>
<div class="activefilters" id="zcd-activeFilters" hidden>
</div>
<div class="bulk" id="zcd-bulk" hidden>
<strong id="zcd-selectedCount">
</strong>
<button class="btn" id="zcd-exportSelected">Export selected</button>
<button class="btn" id="zcd-disableSelected">Disable selected</button>
<button class="plain" id="zcd-clearSelection">Clear selection</button>
</div>
<div class="tablewrap">
<table>
<colgroup id="zcd-tableCols">
</colgroup>
<thead>
<tr>
<th>
<input type="checkbox" id="zcd-selectAll" aria-label="Select all visible contacts">
</th>
<th>
<button class="sort" id="zcd-sortName">
<span id="zcd-nameHeader">Contact</span> <span data-icon="sort">
</span>
</button>
</th>
<th>Contact information</th>
<th id="zcd-typeHeader">Contact type</th>
<th id="zcd-gstinHeader">GSTIN</th>
<th id="zcd-panHeader" hidden>PAN</th>
<th>Status</th>
<th>Actions</th>
</tr>
</thead>
<tbody id="zcd-rows">
<#list directoryModel.rows as row><tr><td></td><td><a href="${sri.buildUrl('../EditContact').addParameter('partyId',row.id).url?html}">${row.name?html}</a></td><td>${row.email?html}<br>${row.phone?html}</td><td>${row.types?join(' / ')?html}</td><td>${row.gstin?html}</td><td>${row.status?html}</td><td></td></tr></#list>
</tbody>
</table>
<div class="empty" id="zcd-empty" hidden>
<strong>No contacts found</strong>
<div style="margin:6px 0 12px">Try another search or change your filters.</div>
<button class="btn" id="zcd-clearAll">Clear search and filters</button>
</div>
</div>
<div class="tablefoot">
<span id="zcd-range">
</span>
<div class="paging">
<label for="zcd-pageSize">Rows per page</label>
<select id="zcd-pageSize">
<option>10</option>
<option>20</option>
<option>50</option>
</select>
<button id="zcd-prev" aria-label="Previous page" data-icon="left">
</button>
<span id="zcd-pageNumbers" style="display:flex;gap:5px">
</span>
<button id="zcd-next" aria-label="Next page" data-icon="right">
</button>
</div>
</div>
</section>
<div id="zcd-error" class="error" role="alert" hidden></div>
<div class="popover floatingmenu" id="zcd-rowMenu" hidden></div>
<div class="toast" id="zcd-toast" role="status" hidden></div>
<dialog class="filterpanel" id="zcd-filterPanel" aria-labelledby="zcd-filterTitle">
<div class="pophead">
<span id="zcd-filterTitle">Filter contacts</span>
<button class="iconbtn" id="zcd-closeFilter" aria-label="Close filters" data-icon="close">
</button>
</div>
<form id="zcd-filterForm" class="filterform">
<div class="filterbody">
<div class="filtersection">
<h3>General</h3>
<div class="filtergrid">
<div class="field wide">
<label for="zcd-orderFilter">Order by</label>
<select id="zcd-orderFilter">
<option value="">Organization name (Asc), First name (Asc)</option>
<option value="orgDesc">Organization name (Desc), First name (Desc)</option>
<option value="nameAsc">Contact name (A–Z)</option>
<option value="nameDesc">Contact name (Z–A)</option>
<option value="firstAsc">First name (Asc)</option>
<option value="lastAsc">Last name (Asc)</option>
<option value="idAsc">Contact ID (Asc)</option>
</select>
</div>
<div class="field">
<label for="zcd-entityFilter" id="zcd-entityLabel">Type</label>
<select id="zcd-entityFilter">
<option value="">All types</option>
<option>Person</option>
<option>Organization</option>
</select>
</div>
<div class="field" id="zcd-roleFilterField">
<label for="zcd-typeFilter">Contact type</label>
<select id="zcd-typeFilter">
<option value="">All contact types</option>
<option>Customer</option>
<option>Supplier</option>
<option>Contact</option>

</select>
</div>
<div class="field">
<label for="zcd-statusFilter">Status</label>
<select id="zcd-statusFilter">
<option value="">Any visible status</option>
<option>Active</option>
<option>Disabled</option>
<option>All</option>
</select>
</div>
<div class="field">
<label for="zcd-generalFilter">Search</label>
<input id="zcd-generalFilter" placeholder="Name, phone, email, GSTIN or ID">
</div>
</div>
</div>
<div class="filtersection">
<h3>Name</h3>
<div class="nameline">
<label for="zcd-orgFilter">Organization name</label>
<div class="nameinputs">
<input id="zcd-orgFilter" placeholder="Enter organization name">
<select id="zcd-orgMatch" aria-label="Organization name match type">
<option>Contains</option>
<option>Equals</option>
<option>Starts with</option>
<option>Ends with</option>
</select>
<label class="checkopt">
<input type="checkbox" id="zcd-orgNot"> Not</label>
<label class="checkopt">
<input type="checkbox" id="zcd-orgCase" checked> Ignore case</label>
</div>
</div>
<div class="nameline">
<label for="zcd-firstFilter">First name</label>
<div class="nameinputs">
<input id="zcd-firstFilter" placeholder="Enter first name">
<select id="zcd-firstMatch" aria-label="First name match type">
<option>Contains</option>
<option>Equals</option>
<option>Starts with</option>
<option>Ends with</option>
</select>
<label class="checkopt">
<input type="checkbox" id="zcd-firstNot"> Not</label>
<label class="checkopt">
<input type="checkbox" id="zcd-firstCase" checked> Ignore case</label>
</div>
</div>
<div class="nameline">
<label for="zcd-lastFilter">Last name</label>
<div class="nameinputs">
<input id="zcd-lastFilter" placeholder="Enter last name">
<select id="zcd-lastMatch" aria-label="Last name match type">
<option>Contains</option>
<option>Equals</option>
<option>Starts with</option>
<option>Ends with</option>
</select>
<label class="checkopt">
<input type="checkbox" id="zcd-lastNot"> Not</label>
<label class="checkopt">
<input type="checkbox" id="zcd-lastCase" checked> Ignore case</label>
</div>
</div>
</div>
<div class="filtersection">
<h3>Tax &amp; registration</h3>
<div class="filtergrid three">
<div class="field">
<label for="zcd-gstinFilter">GSTIN</label>
<input id="zcd-gstinFilter" placeholder="Search GSTIN">
</div>
<div class="field">
<label for="zcd-panFilter">PAN</label>
<input id="zcd-panFilter" placeholder="Search PAN">
</div>
<div class="field">
<label for="zcd-cinFilter">CIN</label>
<input id="zcd-cinFilter" placeholder="Search CIN">
</div>
</div>
</div>
<div class="filtersection">
<h3>Contact information</h3>
<div class="filtergrid">
<div class="field">
<label for="zcd-emailFilter">Email</label>
<input id="zcd-emailFilter" placeholder="Search email">
</div>
<div class="field">
<label for="zcd-phoneFilter">Phone</label>
<input id="zcd-phoneFilter" placeholder="Search phone">
</div>
</div>
</div>
</div>
<div class="popfoot">
<button type="button" class="plain" id="zcd-resetFilter">Clear parameters</button>
<button class="btn primary" type="submit" id="zcd-applyFilter">Apply filters</button>
</div>
</form>
</dialog>
<dialog class="createpanel" id="zcd-createPanel" aria-labelledby="zcd-createTitle">
<form id="zcd-createForm">
<div class="drawerhead"><h2 id="zcd-createTitle">New contact</h2><button type="button" class="iconbtn" id="zcd-closeCreate" aria-label="Close" data-icon="close"></button></div>
<div class="drawerbody">
<div class="error" id="zcd-createError" role="alert" hidden></div>
<div class="field"><label for="zcd-profileType">Profile type</label><select id="zcd-profileType" name="profileType"><option value="Person">Person</option><option value="Organization">Organization</option></select></div>
<div class="field"><label for="zcd-contactName">Contact name <span aria-hidden="true">*</span></label><input id="zcd-contactName" name="contactName" required maxlength="120" autocomplete="name"></div>
<div class="field"><label for="zcd-contactType">Contact type</label><select id="zcd-contactType" name="contactType"><option>Contact</option><option>Customer</option><option>Supplier</option><option value="Both">Customer &amp; Supplier</option></select></div>
<div class="field"><label for="zcd-contactEmail">Email</label><input id="zcd-contactEmail" name="email" type="email" maxlength="254" autocomplete="email"></div>
<div class="field"><label for="zcd-contactPhone">Phone</label><input id="zcd-contactPhone" name="phone" type="tel" maxlength="30" autocomplete="tel"></div>
<div class="field"><label for="zcd-contactGstin">GSTIN</label><input id="zcd-contactGstin" name="gstin" maxlength="15"></div>
<div class="field"><label for="zcd-contactPan">PAN</label><input id="zcd-contactPan" name="pan" maxlength="10"></div>
<div class="field"><label for="zcd-contactCin">CIN</label><input id="zcd-contactCin" name="cin" maxlength="21"></div>
<div class="field"><label for="zcd-contactStatus">Status</label><select id="zcd-contactStatus" name="contactStatus"><option>Active</option><option>Disabled</option></select></div>
</div>
<div class="drawerfoot"><button type="button" class="btn" id="zcd-cancelCreate">Cancel</button><button type="submit" class="btn primary" id="zcd-saveCreate">Save contact</button></div>
</form></dialog>
<img alt="" hidden src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" onload="if(window.zenithContactsDirectoryInit){window.zenithContactsDirectoryInit()}else{var s=document.createElement('script');s.src='/zenithstatic/js/contacts-directory.js?v=3';document.head.appendChild(s)}">
</main>
