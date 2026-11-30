// Small vector illustrations keep ride options crisp without image downloads.
export default function VehicleArt({ type = "car" }) {
  const bike = type === "bike",
    auto = type === "auto",
    xl = type === "xl";
  return (
    <svg className="vehicle-art" viewBox="0 0 100 66" aria-hidden="true">
      <ellipse cx="50" cy="57" rx="39" ry="4" fill="#000" opacity=".08" />
      {bike ? (
        <>
          <circle cx="23" cy="46" r="13" fill="#252525" />
          <circle cx="76" cy="46" r="13" fill="#252525" />
          <circle cx="23" cy="46" r="8" fill="#d2d5d6" />
          <circle cx="76" cy="46" r="8" fill="#d2d5d6" />
          <path
            d="m23 46 21-25 14 25H23l25-10 17-15 11 25"
            fill="none"
            stroke="#555"
            strokeWidth="4"
          />
          <path d="m34 28 22-2 8 10H38Z" fill="#e87532" />
          <path
            d="M32 24h22"
            stroke="#222"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path d="m65 21-4-9h-8" fill="none" stroke="#333" strokeWidth="3" />
          <path d="m68 22 8 1" stroke="#b7bec2" strokeWidth="5" />
        </>
      ) : auto ? (
        <>
          <circle cx="27" cy="50" r="9" fill="#242424" />
          <circle cx="76" cy="50" r="9" fill="#242424" />
          <circle cx="27" cy="50" r="4" fill="#aab1b5" />
          <circle cx="76" cy="50" r="4" fill="#aab1b5" />
          <path
            d="M14 21q0-8 9-8h39l12 9 11 25-8 5H17l-4-7Z"
            fill="#f5c747"
            stroke="#d4a72a"
          />
          <path d="m20 24 38-1 11 13v12H19Z" fill="#158956" />
          <path
            d="m61 23 9 1 8 15-12-2Z"
            fill="#b9d5dc"
            stroke="#2b4b45"
            strokeWidth="2"
          />
          <path d="M26 24h24v21H26Z" fill="#253d32" />
          <path d="M30 26h15v12H30Z" fill="#c1d4ce" />
          <path d="M15 44h64" stroke="#126f47" strokeWidth="4" />
          <rect x="77" y="39" width="6" height="5" rx="2" fill="#fff6c3" />
        </>
      ) : (
        <>
          <path
            d={
              xl
                ? "M9 37 16 18q2-4 9-4h39q7 0 13 9l10 13Z"
                : "m10 38 15-20q3-4 10-4h23q7 0 14 11l12 12Z"
            }
            fill={type === "sedan" ? "#e4e7e9" : "#edf0f1"}
            stroke="#a6acb0"
          />
          <path
            d={
              xl
                ? "m24 19-7 17h26V19Zm24 0v17h29l-10-17Z"
                : "m31 19-12 17h24V19Zm17 0v17h25L61 19Z"
            }
            fill="#536167"
          />
          <path
            d="M8 36q-5 4-3 14l7 3h72l7-5-2-10-20-3Z"
            fill="#e8ebed"
            stroke="#a6acb0"
          />
          <path d="m9 41 19 2 56-1" fill="none" stroke="#fff" strokeWidth="3" />
          <circle cx="25" cy="50" r="9" fill="#25282a" />
          <circle cx="75" cy="50" r="9" fill="#25282a" />
          <circle cx="25" cy="50" r="4" fill="#aeb5ba" />
          <circle cx="75" cy="50" r="4" fill="#aeb5ba" />
          <path d="M7 40h7v5H7" fill="#c94e41" />
          <path d="M84 39h5v5h-5" fill="#fff8cd" />
          <path d="M43 40h6m9 0h6" stroke="#818b91" strokeWidth="1.5" />
        </>
      )}
    </svg>
  );
}
