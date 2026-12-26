import org.moqui.entity.EntityCondition as EC
import java.net.URLEncoder

def org=crmOrganization.activeOrgId ?: '__NO_ORGANIZATION__'
segmentSearch=(context.segmentSearch ?: '').toString().trim().take(120)
segmentWorkspaceTypes=ec.entity.find('moqui.basic.Enumeration').condition('enumTypeId','CustomerSegmentType').orderBy('sequenceNum').useCache(true).list().collectEntries {[(it.enumId):it.description]}
segmentWorkspaceTypeOptions=segmentWorkspaceTypes.collect {id,label -> [id:id,label:label]}
segmentType=segmentWorkspaceTypes.containsKey(context.segmentType) ? context.segmentType : ''
// The Quasar app loads this screen from an /apps URL, so the render mode decides.
def shell=(context.sri?.renderMode=='qvt' || ec.web.request.requestURI.startsWith('/qapps/')) ? '/qapps' : '/apps'
srwBase=shell+'/zenith/Crm/'
def url={Map change -> srwBase+'Segments?'+(crmExportFilters+[segmentSearch:segmentSearch,segmentType:segmentType]+change).findAll {k,v -> v!=null && v.toString()}.collect {k,v -> k+'='+URLEncoder.encode(v.toString(),'UTF-8')}.join('&')}
segmentWorkspaceClose=url([:])
segmentWorkspaceCounts=[total:summarySegments.size(),dynamic:summarySegments.count {it.segmentTypeEnumId=='CstDynamic'},manual:summarySegments.count {it.segmentTypeEnumId=='CstStatic'},customers:totalCustomers]
def query={
 def q=ec.entity.find('zenith.erp.crm.CustomerSegment').condition('organizationPartyId',org).searchFormMap(ec.web.requestParameters,null,'organizationPartyId','segmentName,segmentId',false)
 if(segmentType)q.condition('segmentTypeEnumId',segmentType)
 segmentSearch.tokenize().each {word -> q.condition(ec.entity.conditionFactory.makeCondition(['segmentName','description'].collect {ec.entity.conditionFactory.makeCondition(it,EC.LIKE,'%'+word.replace('%','\\%').replace('_','\\_')+'%').ignoreCase()},EC.OR))}
 q
}
segmentWorkspaceCount=query().count()
segmentWorkspaceFiltered=segmentSearch || segmentType || ['segmentName','segmentTypeEnumId','isActive'].any {ec.web.requestParameters[it]}
def page=ec.web.requestParameters.segmentPage?.toString()?.isInteger() ? Math.max(0,ec.web.requestParameters.segmentPage.toString().toInteger()) : 0
segmentWorkspaceLast=Math.max(0,((segmentWorkspaceCount+24)/25).intValue()-1);page=Math.min(page,segmentWorkspaceLast)
def find=query();if(context.pageNoLimit!=true)find.offset(page*25).limit(25)
segments=find.list();segmentWorkspaceRows=segments.collect {it.getMap()+[typeLabel:segmentWorkspaceTypes[it.segmentTypeEnumId] ?: 'Unspecified',detailUrl:url([selectedSegmentId:it.segmentId,segmentPage:page])]}
segmentWorkspaceClose=url([segmentPage:page])
segmentWorkspacePage=page;segmentWorkspacePrevious=url([segmentPage:page-1]);segmentWorkspaceNext=url([segmentPage:page+1])
crmExportFilters.putAll([segmentSearch:segmentSearch,segmentType:segmentType])
// A primary-key .one() can use the PK cache path. Re-check ownership on the returned value.
def candidate=context.selectedSegmentId ? ec.entity.find('zenith.erp.crm.CustomerSegment').condition('segmentId',context.selectedSegmentId).one() : null
selectedSegment=candidate?.organizationPartyId==org ? candidate : null
def criterionNames=ec.entity.find('moqui.basic.Enumeration').condition('enumTypeId','SegmentCriteriaType').useCache(true).list().collectEntries {[(it.enumId):it.description]}
def operatorNames=[eq:'is',neq:'is not',gt:'more than',gte:'at least',lt:'less than',lte:'at most',between:'between',contains:'contains',('in'):'one of']
selectedSegmentRules=selectedSegment ? ec.entity.find('zenith.erp.crm.SegmentCriteria').condition('segmentId',selectedSegment.segmentId).orderBy('sequenceNum').list().collect {
 it.getMap()+[typeLabel:criterionNames[it.criteriaTypeEnumId] ?: 'Saved criterion',operatorLabel:operatorNames[it.operator] ?: 'matches']
} : []
selectedSegmentMembers=selectedSegment ? ec.entity.find('zenith.erp.crm.SegmentMemberDetail').condition('organizationPartyId',org).condition('segmentId',selectedSegment.segmentId).orderBy('organizationName,firstName,partyId').limit(25).list() : []
segmentWorkspaceError=((ec.web?.savedErrors ?: [])+(ec.web?.savedValidationErrors ?: [])).collect {it instanceof Map ? it.message : it.toString()}.join(' ')
