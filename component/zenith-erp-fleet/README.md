# zenith-erp-fleet

Fleet and vehicle management.

Part of the **ZetaERP / Zenith** multi-tenant POS/ERP (Moqui 4.0). It renders on **/apps** (Bootstrap) and **/qapps** (Quasar) wherever it has screens.

- **Depends on:** base, contacts
- **Contents:** 8 screen file(s) · 1 service file(s) · 1 entity file(s) · 1 data file(s)
- **Screens** (`screen/`): Drivers.xml, EditVehicle.xml, Fleet.xml, FleetDashboard.xml, FuelLog.xml, Trips.xml, VehicleServices.xml, Vehicles.xml
- **Services** (`service/`): FleetServices.xml
- **Entities** (`entity/`, namespace `zenith.erp.fleet`) · **Seed/demo data** (`data/`)

> Cross-cutting conventions — org isolation (`organizationPartyId` scoping + IDOR guards), the two render surfaces, and the four lint guards — are documented in the repo-root `CLAUDE.md` and `CONTRIBUTING.md`. Do not edit billing paths without a no-op-safe check for live tenants.
