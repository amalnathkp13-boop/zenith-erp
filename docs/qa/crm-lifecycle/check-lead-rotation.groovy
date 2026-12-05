// Run with the runtime's Groovy version. Pass component/zenith-erp-crm/script/LeadRotationState.groovy as the first argument.
def members = [], valid = []
def query = { rows ->
    def q = [:]
    q.condition = { Object... a -> q }; q.orderBy = { a -> q }; q.selectFields = { a -> q }
    q.disableAuthz = { -> q }; q.list = { -> rows }
    q
}
def ec = [entity:[find:{ name -> name.endsWith('Member') ? query(members) : query([]) }],
          resource:[script:{ loc, m, ctx -> valid.collect { [userId:it] } }]]
def state = { next -> new GroovyShell(new Binding([ec:ec, organizationPartyId:'org', nextUserId:next])).evaluate(new File(args[0])) }
members = [[userId:'a',sequenceNum:10,isActive:'Y'], [userId:'b',sequenceNum:20,isActive:'N'],
           [userId:'c',sequenceNum:30,isActive:'Y'], [userId:'d',sequenceNum:40,isActive:'Y']]
valid = ['a','b','c']

assert state(null).next.userId == 'a' && state(null).after.userId == 'c'
assert state('c').next.userId == 'c' && state('c').after.userId == 'a'
// Paused (b) and ineligible (d) members are skipped from the pointer onward, wrapping to the start.
assert state('b').next.userId == 'c'
assert state('d').next.userId == 'a'
// A removed pointer falls back to the first eligible member.
assert state('gone').next.userId == 'a'
valid = []
assert state('a').next == null && state('a').after == null
println 'Passed rotation order, pause, eligibility, wrap-around and removed-pointer cases.'
