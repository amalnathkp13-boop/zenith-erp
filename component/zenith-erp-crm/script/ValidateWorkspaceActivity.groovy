def access=ec.service.sync().name('zenith.crm.CrmServices.assert#CrmWrite').call()
workspaceOrg=access.activeOrg
if(!access.allowed) {ec.message.addError('CRM write access and an active organization are required.');return}
requestedOwner=assignedToUserId ?: ec.user.userId
if(requestedOwner!=ec.user.userId) {
 def owners=ec.service.sync().name('zenith.crm.CrmServices.get#AssignmentCandidates').parameters([recordType:'Activity']).call()
 if(!owners.candidates.any {it.userId==requestedOwner}) {ec.message.addError('Choose an eligible owner in your organization.');return}
}
def now=ec.user.nowTimestamp
if(workspaceMode=='schedule' && (!dueDate || dueDate<=now)) ec.message.addError('Choose a future date and time to schedule work.')
if(workspaceMode=='log') {
 if(!activityDate || activityDate>now) ec.message.addError('Logged work must have a date and time that is not in the future.')
 if(activityType=='Note') {outcome='Note saved';durationMinutes=null}
 else if(!outcome?.trim()) ec.message.addError('Enter the outcome of the completed activity.')
}
if(context.nextFollowUpDate && context.nextFollowUpDate<=now) ec.message.addError('The next follow-up must be in the future.')
