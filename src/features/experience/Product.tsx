import App from '../../app/App'
import { AuthGate } from '../auth/AuthGate'

export default function Product() {
  return <AuthGate><App /></AuthGate>
}
