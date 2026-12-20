import { createRoot } from 'react-dom/client'
import { Art } from './Art'
import { useConnection } from './connection'
import { useSound } from './audio'
import { Lobby } from './Lobby'
import { Game } from './Game'
import './base.css'
import './lobby.css'
import './table.css'

function App() {
  const net = useConnection()
  const sound = useSound()
  return <>
    {net.view ? <Game net={net} view={net.view} sound={sound}/> : net.restoring ?
      <div className="restoring" role="status"><Art id="mark"/>正在尝试恢复座位…</div> :
      <Lobby net={net} sound={sound}/>}
    {net.notice && <div role="status" className="toast">{net.notice}</div>}
  </>
}

createRoot(document.getElementById('root')!).render(<App/>)
