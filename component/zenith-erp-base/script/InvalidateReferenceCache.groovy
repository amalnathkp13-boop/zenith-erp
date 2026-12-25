import jakarta.transaction.Status
import jakarta.transaction.Synchronization

// Native invalidation runs during the write. Clear again after completion so a
// concurrent reader cannot leave a pre-commit value cached after a successful save.
// Rollback also clears any values read by the writing transaction.
def entityName = entityValue.resolveEntityName()
def transaction = ec.transaction
def cacheFacade = ec.cache
def clear = {
    ['one', 'list'].each { kind ->
        def name = 'entity.record.' + kind + '.' + entityName
        if (cacheFacade.getCacheNames().contains(name)) cacheFacade.getCache(name).clear()
    }
}
if (transaction.getStatus() == Status.STATUS_ACTIVE) {
    def key = 'zenith.reference-cache.' + entityName
    if (transaction.getActiveSynchronization(key) == null) {
        transaction.putAndEnlistActiveSynchronization(key, [
            beforeCompletion: { -> },
            afterCompletion: { int status -> clear() }
        ] as Synchronization)
    }
} else {
    clear()
}
