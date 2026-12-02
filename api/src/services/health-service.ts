export class HealthService {
  constructor(private pingDatabase: () => Promise<void>) {}

  async databaseIsUp() {
    try {
      await this.pingDatabase()
      return true
    } catch (err) {
      console.log('health: banco fora', err)
      return false
    }
  }
}
