<#assign standardMacroPath = ec.factory.runtimePath?replace('\\', '/')?remove_beginning('/')>
<#include ("file:///" + standardMacroPath + "/template/screen-macro/DefaultScreenMacros.qvt.ftl")>
<#assign standardProductForm = .namespace["form-single"]>
<#assign standardDateTime = .namespace["date-time"]>
<#assign entryQuasar = true>
<#include "ProductEntry.shared.ftl">

<#macro "date-time">
    <#if (formSingleId!"") != "NewAdjForm" || .node?parent?parent["@name"]! != "newAdjustmentDate">
        <@standardDateTime/><#return>
    </#if>
    <#-- An explicit anchor avoids QPopupProxy's cover mode for a direct QDate child. -->
    <q-input id="NewAdjForm_newAdjustmentDate" class="sa-date-field" name="newAdjustmentDate"
             label="Date" v-model="${fieldsJsName}.newAdjustmentDate" dense outlined stack-label
             mask="####-##-##" fill-mask<#if formDisabled!> disable</#if>>
        <template v-slot:prepend>
            <q-btn type="button" icon="event" aria-label="Open date calendar" aria-haspopup="menu" flat dense
                   @click="$refs.newAdjustmentCalendar.toggle($event)"></q-btn>
            <q-menu ref="newAdjustmentCalendar"
                    target="#NewAdjForm .sa-date-field .q-field__control" no-parent-event
                    anchor="bottom left" self="top left" :offset="[0, 6]">
                <q-date class="sa-date-calendar" v-model="${fieldsJsName}.newAdjustmentDate" mask="YYYY-MM-DD" minimal
                        @input="$refs.newAdjustmentCalendar.hide()"></q-date>
            </q-menu>
        </template>
    </q-input>
</#macro>
