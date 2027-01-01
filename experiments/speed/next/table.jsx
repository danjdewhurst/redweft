export default ({ port, tides }) => <main><h1>{port.name}</h1><p>{port.area}</p><table><tbody>
  {tides.map(tide => <tr key={tide.day + tide.time}>
    <td>{`Day ${tide.day}`}</td><td>{tide.time}</td><td>{tide.kind}</td><td>{`${tide.height} cm`}</td>
  </tr>)}
</tbody></table></main>;
